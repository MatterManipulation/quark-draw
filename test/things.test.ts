// Agents' tools on a board, each through the editor's own making and the
// board's one door, with Matter's page stood in for by a fixed measure: every
// text's width comes from it, so a size that counted characters would differ.

import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import { randomId, reseed } from "@excalidraw/common";
import { runQuark, startQuark } from "@matter/testing";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Schema from "effect/Schema";
import * as SchemaAST from "effect/SchemaAST";
import * as TestClock from "effect/testing/TestClock";
import draw from "../src/index.js";
import { BoardScene, Boards, Changes, OneChange, Page, Things } from "../src/service.js";
import { STORE_FILE } from "../src/store.js";

/** The page's stand-in: a width per character that varies by character, so
 * it is no count of characters, scaled by the font's size. */
const widthOf = (text: string, font: string) =>
  ([...text].reduce((sum, char) => sum + (char === " " ? 4 : 6 + (char.charCodeAt(0) % 7)), 0) *
    Number.parseFloat(font)) /
  20;

/** What the stand-in needs of a quark under test, either runner's. */
interface Quark {
  readonly until: Effect.Success<ReturnType<typeof startQuark<typeof draw>>>["until"];
  readonly call: Effect.Success<ReturnType<typeof startQuark<typeof draw>>>["call"];
}
type Stored = Record<string, unknown> & {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  version: number;
  isDeleted: boolean;
};

/** Answers each measure the backend asks of the page, as the Controller does,
 * by `measure`; each ask answered is counted in `asked`. */
const standIn = (quark: Quark, measure = widthOf, asked = { count: 0 }) =>
  Effect.forkScoped(
    Effect.gen(function* () {
      const answered = new Set<string>();
      for (;;) {
        const { measures } = yield* quark.until(Page.asks, (state) =>
          state.measures.some(({ id }) => !answered.has(id)),
        );
        for (const ask of measures.filter(({ id }) => !answered.has(id))) {
          answered.add(ask.id);
          asked.count++;
          yield* quark.call(Page.measured, {
            ask: ask.id,
            widths: ask.fonts.map(({ font, texts }) => texts.map((text) => measure(text, font))),
          });
        }
      }
    }),
  );

/** The board's things as its open window has them, by id, deleted ones
 * included. */
const stored = (scene: Scene) =>
  Effect.map(
    scene.until(() => true),
    ({ things }) =>
      Object.fromEntries(
        Object.entries(things).map(([id, text]) => [id, JSON.parse(text) as Stored]),
      ),
  );

const labelOf = (things: Record<string, Stored>, id: string) =>
  Object.values(things).find((thing) => thing.containerId === id && !thing.isDeleted);

/** A board open in a window for the whole test, as a person has it. The ids
 * the editor makes count from id0, too short for an agent to be told less. */
const launch = Effect.gen(function* () {
  reseed(1);
  const quark = yield* startQuark(draw);
  const { id: board } = yield* quark.call(Boards.create, { title: "Launch plan" });
  const scene = yield* quark.follow(BoardScene.scene, { board });
  return { quark, board, scene };
});
type Scene = Effect.Success<typeof launch>["scene"];

it.effect("a thing put beside a crowded one goes past every other, however many there are", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "hub", kind: "box", at: { x: 0, y: 0 } },
        ...Array.from({ length: 110 }, (_, index) => ({
          ref: `step ${index}`,
          kind: "box" as const,
          near: { of: "hub", side: "right" as const },
        })),
      ],
    });
    const things = yield* stored(scene);
    const lefts = Object.values(made).map((id) => (things[id] as Stored).x);
    expect(new Set(lefts).size).toBe(111);
  }),
);

it.effect(
  "added things take the page's measure of their text, and arrows bind what they join",
  () =>
    Effect.gen(function* () {
      const { quark, board, scene } = yield* launch;
      yield* standIn(quark);
      const { made, arrows } = yield* quark.agent.call(Things.add, {
        board,
        things: [
          { ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 } },
          { ref: "api", kind: "box", text: "API", near: { of: "client", side: "right" } },
          { ref: "remember", kind: "note", text: "Rate limits", color: "yellow" },
          { ref: "title", kind: "text", text: "Launch", at: { x: 0, y: -100 } },
        ],
        arrows: [{ from: "client", to: "api", text: "calls" }],
      });
      const things = yield* stored(scene);
      const client = things[made.client as string] as Stored;
      const api = things[made.api as string] as Stored;
      const title = things[made.title as string] as Stored;
      // A text is as wide as the page measured it, in the editor's default font.
      expect(title).toMatchObject({ type: "text", text: "Launch", x: 0, y: -100 });
      expect(title.width).toBe(widthOf("Launch", `${title.fontSize}px`));
      expect(labelOf(things, api.id)?.width).toBe(
        widthOf("API", `${labelOf(things, api.id)?.fontSize}px`),
      );
      // Beside the client, clear of it, on its right.
      expect(api.x).toBeGreaterThan(client.x + client.width);
      expect(Math.abs(api.y + api.height / 2 - (client.y + client.height / 2))).toBeLessThan(1);
      expect(things[made.remember as string]).toMatchObject({
        type: "stickynote",
        backgroundColor: "#ffec99",
      });
      // The arrow is bound at both ends, and both list it, as one a person draws.
      const arrow = things[arrows[0] as string] as Stored & {
        startBinding: { elementId: string };
        endBinding: { elementId: string };
      };
      expect(arrow.startBinding.elementId).toBe(client.id);
      expect(arrow.endBinding.elementId).toBe(api.id);
      expect(client.boundElements).toContainEqual({ id: arrow.id, type: "arrow" });
      expect(labelOf(things, arrow.id)).toMatchObject({ text: "calls" });
    }),
);

it.effect("a long label wraps at the measured widths and its box grows to hold it", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const text = "Gateway that checks every token before it reaches the service";
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "gate", kind: "box", text, size: { w: 160, h: 60 } }],
    });
    const things = yield* stored(scene);
    const box = things[made.gate as string] as Stored;
    const label = labelOf(things, box.id) as Stored & { text: string; fontSize: number };
    const lines = label.text.split("\n");
    expect(lines.length).toBeGreaterThan(1);
    // Every line fits the box by the page's measure, and the box grew to hold them.
    for (const line of lines)
      expect(widthOf(line, `${label.fontSize}px`)).toBeLessThanOrEqual(box.width);
    expect(box.height).toBeGreaterThan(60);
    expect(box.width).toBe(160);
  }),
);

/** Words that wrap onto about `lines` lines 200 wide at the default size. */
const paragraph = (lines: number) =>
  Array.from({ length: lines * 4 }, (_, index) => `word${index % 9}x`).join(" ");

it.effect(
  "wrapped text of 2, 10 and 50 lines is measured whole, as a text, a label and on a note",
  () =>
    Effect.gen(function* () {
      const { quark, board, scene } = yield* launch;
      const asked = { count: 0 };
      yield* standIn(quark, widthOf, asked);
      for (const lines of [2, 10, 50]) {
        const text = paragraph(lines);
        asked.count = 0;
        const { made, elements } = yield* quark.agent.call(Things.add, {
          board,
          things: [
            { ref: "box", kind: "box", text, size: { w: 200, h: 80 } },
            { ref: "note", kind: "note", text },
            { ref: "free", kind: "text", text, size: { w: 200, h: 20 } },
          ],
          elements: [{ type: "text", text, width: 200, autoResize: false }],
        });
        // Measured in a few asks, however many lines it wraps onto.
        expect(asked.count).toBe(2);
        const things = yield* stored(scene);
        const texts = [
          labelOf(things, made.box as string),
          labelOf(things, made.note as string),
          things[made.free as string],
          things[elements[0] as string],
        ] as (Stored & { text: string; fontSize: number })[];
        for (const each of texts) {
          const wrapped = each.text.split("\n");
          expect(wrapped.length).toBeGreaterThan(1);
          // Every line fits by the page's measure; a label is as wide as its widest
          // line, a text as wide as it was given.
          for (const line of wrapped)
            expect(widthOf(line, `${each.fontSize}px`)).toBeLessThanOrEqual(each.width);
          expect(each.width).toBe(
            each.containerId
              ? Math.max(...wrapped.map((line) => widthOf(line, `${each.fontSize}px`)))
              : 200,
          );
          expect(wrapped.join(" ")).toBe(text);
        }
        expect(things[made.box as string]?.height).toBeGreaterThan(texts[0]?.height as number);
      }
    }),
);

it.effect("a font's kerning between words doesn't keep a long text from being measured", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    // A line is wider than its words measured apart: kerned at each space.
    const kerned = (text: string, font: string) =>
      widthOf(text, font) + 0.7 * (text.match(/\S(?= \S)/g)?.length ?? 0);
    const asked = { count: 0 };
    yield* standIn(quark, kerned, asked);
    const text = paragraph(50);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "box", kind: "box", text, size: { w: 200, h: 80 } },
        { ref: "note", kind: "note", text },
        { ref: "free", kind: "text", text, size: { w: 200, h: 20 } },
      ],
    });
    expect(asked.count).toBeLessThanOrEqual(3);
    const things = yield* stored(scene);
    for (const each of [
      labelOf(things, made.box as string),
      labelOf(things, made.note as string),
      things[made.free as string],
    ] as (Stored & { text: string; fontSize: number })[])
      for (const line of each.text.split("\n"))
        expect(kerned(line, `${each.fontSize}px`)).toBeLessThanOrEqual(each.width);
  }),
);

it.effect(
  "one call adds 200 things, 200 arrows and 200 elements, answered within an agent's cap",
  () =>
    Effect.gen(function* () {
      const { quark, board, scene } = yield* launch;
      yield* standIn(quark);
      const MOST = 200;
      // The longest refs a call takes.
      const ref = (kind: string, index: number) =>
        `${kind}${String(index).padStart(32 - kind.length, "0")}`;
      const answer = yield* quark.agent.mcp("matter_quark_add", {
        board,
        things: Array.from({ length: MOST }, (_, index) => ({
          ref: ref("step", index),
          kind: "box",
          text: `Step ${index}`,
          at: { x: (index % 20) * 300, y: Math.floor(index / 20) * 200 },
        })),
        arrows: Array.from({ length: MOST }, (_, index) => ({
          from: ref("step", index),
          to: ref("step", (index + 1) % MOST),
        })),
        elements: Array.from({ length: MOST }, (_, index) => ({
          ref: ref("mark", index),
          type: "ellipse",
          x: (index % 20) * 300,
          y: 3000 + Math.floor(index / 20) * 200,
          width: 40,
          height: 40,
        })),
      });
      const text = (answer.content as { text: string }[])[0]?.text ?? "";
      const made = JSON.parse(text) as {
        made: Record<string, string>;
        arrows: string[];
        elements: string[];
      };
      expect(Object.keys(made.made)).toHaveLength(MOST * 2);
      expect(made.arrows).toHaveLength(MOST);
      // Within what an agent's answer holds, with Matter's ids, 21 characters each.
      const widened = text.replace(/"id\d+"/g, `"${"x".repeat(21)}"`);
      expect(Buffer.byteLength(widened)).toBeLessThan(65_536);
      const things = yield* stored(scene);
      expect(Object.values(things).filter(({ isDeleted }) => !isDeleted)).toHaveLength(MOST * 4);
      yield* quark.agent.call(Things.erase, {
        board,
        things: Object.values(made.made).slice(0, MOST),
      });
      const left = Object.values(yield* stored(scene)).filter(({ isDeleted }) => !isDeleted);
      // Each box, its label and its arrows went in one call.
      expect(left).toHaveLength(MOST);
    }),
);

it.effect("show asks the board's windows to go to things, and says when none shows it", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "api", kind: "box", text: "API" }],
    });
    const api = made.api as string;
    // Not a read: it moves what is in front of the person, so its call is said.
    expect(yield* quark.agent.describe(Things.show, { board, things: [api] })).toBe("Show API");
    expect(yield* quark.agent.describe(Things.show, { board })).toBe("Show all of Launch plan");
    expect(
      yield* quark.agent.describe(Things.show, { board, things: ["nothing"] }),
    ).toBeUndefined();
    expect(yield* quark.agent.call(Things.show, { board, things: [api] })).toBe(
      "The window of Launch plan went to a thing.",
    );
    expect((yield* scene.until(() => true)).shown).toEqual({ things: [api], asks: 1 });
    expect(yield* quark.agent.call(Things.show, { board })).toBe(
      "The window of Launch plan shows all of it.",
    );
    expect((yield* scene.until(() => true)).shown).toEqual({ things: [], asks: 2 });
    // Nothing on the board changed.
    expect(Object.keys(yield* stored(scene))).toHaveLength(2);
    expect(
      yield* Effect.flip(quark.agent.call(Things.show, { board, things: ["nothing"] })),
    ).toMatchObject({ _tag: "THING_GONE" });
    // A board nobody looks at has no window to move.
    const { id: closed } = yield* quark.call(Boards.create, { title: "Closed" });
    expect(yield* Effect.flip(quark.agent.call(Things.show, { board: closed }))).toMatchObject({
      _tag: "BOARD_NOT_OPEN",
    });
  }),
);

it.effect("add with a title makes the board it draws on, and answers its id", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw);
    const things = ["a", "b", "c"].map((ref) => ({ ref, kind: "box" as const }));
    const drawing = { title: " Launch plan ", things };
    expect(yield* quark.agent.describe(Things.add, drawing)).toBe(
      "Add 3 boxes to a new board, Launch plan",
    );
    const { board, made } = yield* quark.agent.call(Things.add, drawing);
    expect(Object.keys(made)).toEqual(["a", "b", "c"]);
    expect(yield* quark.call(Boards.list)).toMatchObject([
      { id: board, title: "Launch plan", things: 3 },
    ]);
    // On a board already there, the answer holds no board.
    const more = { board: "Launch plan", things: [{ ref: "d", kind: "box" as const }] };
    expect(yield* quark.agent.call(Things.add, more)).not.toHaveProperty("board");
    // A title alone makes an empty board.
    expect(yield* quark.agent.describe(Things.add, { title: "Hiring" })).toBe(
      "Make an empty board, Hiring",
    );
    const empty = yield* quark.agent.call(Things.add, { title: "Hiring" });
    expect(empty).toMatchObject({ made: {}, arrows: [], elements: [] });
    expect((yield* quark.call(Boards.list)).find(({ id }) => id === empty.board)).toMatchObject({
      title: "Hiring",
      things: 0,
    });
  }),
);

it.effect("add with a title that fails leaves no board", () =>
  Effect.gen(function* () {
    const quark = yield* startQuark(draw);
    const title = "Launch plan";
    // Refused before the board is made.
    expect(
      yield* Effect.flip(
        quark.agent.call(Things.add, { title, arrows: [{ from: "here", to: "there" }] }),
      ),
    ).toMatchObject({ _tag: "THING_GONE" });
    expect(yield* quark.call(Boards.list)).toEqual([]);
    // Refused as it is written, the board already made.
    const db = yield* Effect.acquireRelease(
      Effect.sync(() => new Database(join(quark.dataDir, STORE_FILE))),
      (db) => Effect.sync(() => db.close()),
    );
    db.exec(`CREATE TRIGGER refuse_write BEFORE INSERT ON things
      BEGIN SELECT RAISE(ABORT, 'write refused'); END`);
    expect(
      yield* Effect.flip(
        quark.agent.call(Things.add, { title, things: [{ ref: "a", kind: "box" }] }),
      ),
    ).toMatchObject({ _tag: "STORE_FAILED" });
    expect(yield* quark.call(Boards.list)).toEqual([]);
    yield* quark.restart;
    expect(yield* quark.call(Boards.list)).toEqual([]);
  }),
);

it.effect("add takes a board or a title, and says so when given both or neither", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* launch;
    const things = [{ ref: "a", kind: "box" as const }];
    for (const input of [{ things }, { board, title: "Hiring", things }])
      expect(yield* Effect.flip(quark.agent.call(Things.add, input))).toMatchObject({
        _tag: "ONE_BOARD_NEEDED",
        message: "Give either a board to draw on or the title of a new one.",
      });
    expect(yield* quark.call(Boards.list)).toMatchObject([{ id: board, things: 0 }]);
  }),
);

it.effect("edit and erase change the board as the window would", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 } },
        { ref: "api", kind: "box", text: "API", at: { x: 0, y: 400 } },
        { ref: "db", kind: "ellipse", text: "Store", at: { x: 600, y: 400 } },
      ],
      arrows: [
        { from: "client", to: "api" },
        { from: "api", to: "db" },
      ],
    });
    const api = made.api as string;

    const edited = yield* quark.agent.call(Things.edit, {
      board,
      changes: [{ thing: api, text: "Gateway" }],
    });
    expect(edited).toMatch(new RegExp(`^${api} box "Gateway" at 0,400 `));

    const moved = yield* quark.agent.call(Things.edit, {
      board,
      changes: [
        {
          thing: api,
          near: { of: made.client as string, side: "right" },
        },
      ],
    });
    let things = yield* stored(scene);
    const client = things[made.client as string] as Stored;
    const now = things[api] as Stored;
    expect(moved).toContain(`${api} box "Gateway"`);
    expect(now.x).toBeGreaterThan(client.x + client.width);
    // Its label and its arrow came with it.
    expect(labelOf(things, api)).toMatchObject({ text: "Gateway" });
    expect((labelOf(things, api) as Stored).x).toBeGreaterThan(now.x);
    const toApi = things[arrows[0] as string] as Stored & { points: [number, number][] };
    const end = toApi.points[toApi.points.length - 1] as [number, number];
    expect(toApi.x + end[0]).toBeGreaterThan(client.x + client.width - 1);

    expect(yield* quark.agent.call(Things.erase, { board, things: [api] })).toBe(
      "Removed a thing and 2 arrows.",
    );
    things = yield* stored(scene);
    // The thing, its label and both its arrows go; what they joined no longer lists them.
    expect(things[api]?.isDeleted).toBe(true);
    for (const arrow of arrows) expect(things[arrow]?.isDeleted).toBe(true);
    expect(things[made.client as string]?.boundElements).toEqual([
      expect.objectContaining({ type: "text" }),
    ]);
    expect(things[made.db as string]?.isDeleted).toBe(false);
  }),
);

it.effect("many changes are one write, each made on what those before it left", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "a", kind: "box", text: "A", at: { x: 0, y: 0 }, size: { w: 200, h: 80 } },
        { ref: "b", kind: "box", text: "B", at: { x: 0, y: 400 }, size: { w: 200, h: 80 } },
        { ref: "title", kind: "text", text: "Old", at: { x: 1260, y: 20 } },
      ],
      arrows: [{ from: "a", to: "b" }],
    });
    const [a, b, title, arrow] = [made.a, made.b, made.title, arrows[0]] as string[] as [
      string,
      string,
      string,
      string,
    ];
    const before = yield* stored(scene);
    const call = (...changes: OneChange[]) => quark.agent.call(Things.edit, { board, changes });
    // One that can't be made refuses them all, and its failure names its thing.
    for (const [change, failure] of [
      [
        { thing: "nowhere", fill: "red" },
        { _tag: "THING_GONE", thing: "nowhere" },
      ],
      [
        { thing: title, fill: "red" },
        { _tag: "TAKES_NO_COLOR", thing: title },
      ],
      [
        { thing: arrow, textAlign: "left" },
        { _tag: "TAKES_NO_TEXT", thing: arrow },
      ],
      [
        { thing: title, text: "", angle: 1 },
        { _tag: "THING_GONE", thing: title },
      ],
    ] as const)
      expect(yield* Effect.flip(call({ thing: a, at: { x: 5, y: 5 } }, change))).toMatchObject(
        failure,
      );
    expect(yield* stored(scene)).toEqual(before);

    const answer = yield* call(
      { thing: title, text: "" },
      { thing: a, at: { x: 1000, y: 0 } },
      // Beside where A is now, in the room the removed text left.
      { thing: b, text: "Gateway", fill: "red", near: { of: a, side: "right" } },
      { thing: arrow, at: { x: 0, y: 900 } },
      // From where the change before put it.
      { thing: arrow, size: { w: 300, h: 50 } },
    );
    expect(answer.split("\n")).toEqual([
      "Removed: it had no text left.",
      `${a} box "A" at 1000,0 size 200x80`,
      `${b} box "Gateway" at 1260,0 size 200x80 red`,
      expect.stringContaining(`${arrow} arrow (0,900) -> (300,`),
      expect.stringContaining(`${arrow} arrow (0,900) -> (300,`),
    ]);
    const things = yield* stored(scene);
    expect(things[title]?.isDeleted).toBe(true);
    expect(things[b]).toMatchObject({ backgroundColor: "#ffc9c9" });
    expect(yield* Effect.flip(call({ thing: title, at: { x: 0, y: 0 } }))).toMatchObject({
      _tag: "THING_GONE",
    });
  }),
);

it.effect("an answer past what Matter carries stops at a whole line, with every change made", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const refs = Array.from({ length: 40 }, (_, index) => `t${index}`);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: refs.map((ref) => ({ ref, kind: "text" as const, text: "word ".repeat(400) })),
    });
    const ids = refs.map((ref) => made[ref] as string);
    const answer = yield* quark.agent.call(Things.edit, {
      board,
      changes: ids.map((thing) => ({ thing, stroke: "red" })),
    });
    expect(Buffer.byteLength(answer)).toBeLessThan(61_000);
    expect(answer.split("\n").at(-1)).toBe("All changes were made: read the outline for the rest.");
    const things = yield* stored(scene);
    for (const id of ids) expect(things[id]).toMatchObject({ strokeColor: "#e03131" });
  }),
);

it("a change of nothing, and no changes, are refused in plain words", () => {
  const refused = (changes: unknown) => String(Schema.decodeUnknownExit(Changes)(changes));
  expect(refused([{ thing: "a" }])).toContain("Say what to change about this thing");
  expect(refused([])).toContain("Give at least one change");
  expect(refused([{ thing: "a", angle: 0 }])).toMatch(/^Success/);
});

it.effect("each change is said in one line by the names on the board", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* launch;
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 } },
        { ref: "api", kind: "box", text: "API", at: { x: 400, y: 0 } },
        { ref: "db", kind: "box", text: "Store", at: { x: 800, y: 0 } },
        { ref: "blank", kind: "ellipse", at: { x: 0, y: 400 } },
      ],
      arrows: [
        { from: "client", to: "api" },
        { from: "api", to: "db" },
      ],
    });
    const api = made.api as string;
    expect(
      yield* quark.agent.describe(Things.add, {
        board,
        things: [
          { ref: "a", kind: "box", text: "A" },
          { ref: "b", kind: "box" },
          { ref: "c", kind: "note" },
        ],
        arrows: [
          { from: "a", to: "b" },
          { from: "b", to: "c" },
        ],
      }),
    ).toBe("Add 2 boxes, a note and 2 arrows to Launch plan");
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [{ thing: api, text: "Gateway" }],
      }),
    ).toBe("Write Gateway on API");
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [
          {
            thing: made.blank as string,
            text: "Cache",
          },
        ],
      }),
    ).toBe("Write Cache on an ellipse");
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [
          {
            thing: api,
            near: { of: made.client as string, side: "right" },
          },
        ],
      }),
    ).toBe("Move API");
    const client = made.client as string;
    const several = (...changes: OneChange[]) =>
      quark.agent.describe(Things.edit, { board, changes });
    expect(yield* several({ thing: api, text: "Hub", at: { x: 0, y: 0 } })).toBe(
      "Write Hub on API",
    );
    expect(yield* several({ thing: api, fill: "red" }, { thing: client, angle: 1 })).toBe(
      "Change 2 things on Launch plan",
    );
    expect(yield* several({ thing: api, fill: "red" }, { thing: api, angle: 1 })).toBe(
      "Change API",
    );
    expect(yield* quark.agent.describe(Things.erase, { board, things: [api] })).toBe(
      "Remove API and 2 arrows",
    );
    expect(
      yield* quark.agent.describe(Things.erase, { board, things: [api, made.client as string] }),
    ).toBe("Remove 2 things and 2 arrows from Launch plan");
  }),
);

it.effect("add answers each new thing's id by its start", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* launch;
    for (let made = 0; made < 1000; made++) randomId();
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "api", kind: "box" }],
    });
    expect(made).toEqual({ api: "id10" });
  }),
);

it.effect("the start of an id stands for it in every call, unless it fits two things or none", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "api", kind: "box", at: { x: 0, y: 0 } }],
    });
    // Things with ids as long as the editor makes them, two alike at their start.
    const box = (yield* stored(scene))[made.api as string] as Stored;
    const [one, two, far] = [
      "Kp3x1aaaaaaaaaaaaaaaa",
      "Kp3x2bbbbbbbbbbbbbbbb",
      "Qw7zcccccccccccccccc",
    ];
    yield* quark.call(BoardScene.commit, {
      board,
      things: [one, two, far].map((id, index) =>
        JSON.stringify({ ...box, id, x: 1000 * (index + 1) }),
      ),
    });
    const read = (from?: string) =>
      quark.agent.call(Things.outline, { board, ...(from ? { from } : {}) });
    expect((yield* read()).split("\n").slice(2)).toEqual([
      "A box without a size is 200x80.",
      "Kp3x1 box at 1000,0",
      "Kp3x2 box at 2000,0",
      "Qw7z box at 3000,0",
      `${box.id} box at 0,0`,
    ]);
    expect((yield* read("Qw7z")).split("\n").slice(0, 3)).toEqual([
      `Board "Launch plan" (${board}), from Qw7z:`,
      "A box without a size is 200x80.",
      "Qw7z box at 3000,0",
    ]);

    // A ref of the call wins over the start of an id; a start goes where an id does.
    const added = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "Kp3x2", kind: "box", at: { x: 0, y: 500 } },
        { ref: "by", kind: "box", near: { of: "Qw7z", side: "right" } },
      ],
      arrows: [
        { from: "Kp3x1", to: "Qw7zcc" },
        { from: "Kp3x2", to: far as string },
      ],
      elements: [
        { type: "text", text: "Far", containerId: "Qw7z" },
        {
          type: "arrow",
          x: 0,
          y: 0,
          points: [
            [0, 0],
            [10, 0],
          ],
          startBinding: { elementId: "Kp3x1" },
          endBinding: { elementId: "Qw7z" },
        },
      ],
    });
    let things = yield* stored(scene);
    const ends = (id: string | undefined) => {
      const { startBinding, endBinding } = things[id as string] as Line;
      return [startBinding?.elementId, endBinding?.elementId];
    };
    expect(added.arrows.map(ends)).toEqual([
      [one, far],
      [added.made.Kp3x2, far],
    ]);
    expect(ends(added.elements[1])).toEqual([one, far]);
    expect(labelOf(things, far as string)).toMatchObject({ text: "Far" });
    expect(things[added.made.by as string]?.x).toBe(3000 + 200 + 60);

    expect(yield* quark.agent.describe(Things.show, { board, things: ["Qw7z"] })).toBe("Show Far");
    yield* quark.agent.call(Things.show, { board, things: ["Qw7z"] });
    // The window is told the whole id.
    expect((yield* scene.until(() => true)).shown.things).toEqual([far]);
    const edit = { board, changes: [{ thing: "Kp3x1", text: "One", fill: "blue" }] };
    expect(yield* quark.agent.describe(Things.edit, edit)).toBe(
      "Write One on a box and colour it blue",
    );
    expect(yield* quark.agent.call(Things.edit, edit)).toBe(
      'Kp3x1 box "One" at 1000,0 size 200x80 blue',
    );
    const move = {
      board,
      changes: [{ thing: "Kp3x2", near: { of: "Kp3x1", side: "below" as const } }],
    };
    expect(yield* quark.agent.describe(Things.edit, move)).toBe("Move a box");
    expect(yield* quark.agent.call(Things.edit, move)).toBe("Kp3x2 box at 1000,140 size 200x80");

    // A start of two, of none, or too short a one is refused as an unknown id is.
    for (const thing of ["Kp3x", "Kp3x3", "Qw7"]) {
      const gone = { _tag: "THING_GONE", thing };
      const arrows = [{ from: "Qw7z", to: thing }];
      expect(yield* Effect.flip(read(thing))).toMatchObject(gone);
      expect(
        yield* Effect.flip(quark.agent.call(Things.look, { board, things: [thing] })),
      ).toMatchObject(gone);
      expect(yield* Effect.flip(quark.agent.call(Things.add, { board, arrows }))).toMatchObject(
        gone,
      );
      expect(
        yield* Effect.flip(
          quark.agent.call(Things.edit, { board, changes: [{ thing, text: "No" }] }),
        ),
      ).toMatchObject(gone);
      const erase = { board, things: [thing] };
      expect(yield* quark.agent.describe(Things.erase, erase)).toBeUndefined();
      expect(yield* Effect.flip(quark.agent.call(Things.erase, erase))).toMatchObject(gone);
    }

    expect(yield* quark.agent.describe(Things.erase, { board, things: ["Kp3x2"] })).toBe(
      "Remove a box",
    );
    yield* quark.agent.call(Things.erase, { board, things: ["Kp3x2"] });
    things = yield* stored(scene);
    expect([one, two, far].map((id) => things[id as string]?.isDeleted)).toEqual([
      false,
      true,
      false,
    ]);
    // With its like gone, neither's start comes to stand for the other.
    expect(yield* read()).toContain('Kp3x1 box "One"');
    for (const thing of ["Kp3x", "Kp3x2"])
      expect(yield* Effect.flip(read(thing))).toMatchObject({ _tag: "THING_GONE", thing });
  }),
);

it.effect("a label written on a thing is said with the thing and its words", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* launch;
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "api", kind: "box", text: "API", at: { x: 0, y: 0 } }],
      elements: [{ ref: "blank", type: "ellipse", x: 400, y: 0, width: 100, height: 60 }],
    });
    const label = (containerId: string, more: Record<string, unknown> = {}) => ({
      type: "text",
      text: "Unexpected",
      containerId,
      ...more,
    });
    const said = (elements: Record<string, unknown>[]) =>
      quark.agent.describe(Things.add, { board, elements: elements as never });
    expect(yield* said([label(made.blank as string)])).toBe("Write Unexpected on an ellipse");
    expect(yield* said([label(made.api as string)])).toBe("Write Unexpected on API");
    expect(
      yield* said([
        { ref: "db", type: "rectangle", x: 0, y: 300, width: 100, height: 60 },
        label("db", { text: "Store" }),
        label(made.api as string),
      ]),
    ).toBe("Add a box and a label to Launch plan");
  }),
);

it("an agent is told what no words and a turn mean, as the tools take them", () => {
  const said = (schema: { ast: SchemaAST.AST } | undefined) =>
    schema ? SchemaAST.resolveDescription(schema.ast) : undefined;
  // "" removes the words, and leaving text out keeps them.
  expect(said(OneChange.fields.text)).toMatch(/"" takes them away.*left out, they stay/);
  // An angle is where the turn ends, not a turn by it.
  expect(said(OneChange.fields.angle)).toMatch(/absolute/);
});

it.effect("a change that loses to a newer copy fails THING_CHANGED and writes nothing", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    const standing = yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "api", kind: "box", text: "API", at: { x: 0, y: 0 } }],
    });
    yield* Fiber.interrupt(standing);
    const api = made.api as string;
    // The agent's edit waits on the page for its measure...
    const editing = yield* Effect.forkScoped(
      Effect.flip(
        quark.agent.call(Things.edit, { board, changes: [{ thing: api, text: "Gateway" }] }),
      ),
    );
    const { measures } = yield* quark.until(Page.asks, (state) => state.measures.length > 0);
    // ...while the person moves the box in the window.
    const before = (yield* stored(scene))[api] as Stored;
    const theirs = { ...before, x: 500, version: before.version + 1, versionNonce: 7 };
    yield* quark.call(BoardScene.commit, { board, things: [JSON.stringify(theirs)] });
    const ask = measures[0] as (typeof measures)[number];
    yield* quark.call(Page.measured, {
      ask: ask.id,
      widths: ask.fonts.map(({ font, texts }) => texts.map((text) => widthOf(text, font))),
    });
    expect(yield* Fiber.join(editing)).toMatchObject({ _tag: "THING_CHANGED" });
    const things = yield* stored(scene);
    expect(things[api]).toMatchObject({ x: 500, version: before.version + 1 });
    expect(labelOf(things, api)).toMatchObject({ text: "API" });
  }),
);

it.effect(
  "a page that doesn't answer fails the change in time, and its late answer changes nothing",
  () =>
    Effect.gen(function* () {
      const { quark, board, scene } = yield* launch;
      const adding = yield* Effect.forkScoped(
        Effect.flip(
          quark.agent.call(Things.add, {
            board,
            things: [{ ref: "api", kind: "box", text: "API" }],
          }),
        ),
      );
      const { measures } = yield* quark.until(Page.asks, (state) => state.measures.length > 0);
      const ask = measures[0] as (typeof measures)[number];
      yield* TestClock.adjust("10 seconds");
      expect(yield* Fiber.join(adding)).toMatchObject({ _tag: "PAGE_UNANSWERED" });
      // The ask is gone from what the page follows, and an answer now is taken by nothing.
      expect((yield* quark.read(Page.asks)).measures).toEqual([]);
      yield* quark.call(Page.measured, {
        ask: ask.id,
        widths: ask.fonts.map(({ texts }) => texts.map(() => 10)),
      });
      expect(yield* stored(scene)).toEqual({});
      expect((yield* quark.call(Boards.list))[0]?.things).toBe(0);
    }),
);

it.effect("a picture the page draws reaches the agent attached, of the region asked", () =>
  Effect.gen(function* () {
    // Built and hosted as Matter runs it, which carries an answer's parts.
    const quark = yield* runQuark({ folder: join(import.meta.dirname, "..") });
    const { id: board } = yield* quark.call(Boards.create, { title: "Launch plan" });
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "api", kind: "box", text: "API", at: { x: 0, y: 0 } },
        { ref: "far", kind: "box", text: "Far", at: { x: 5000, y: 0 } },
      ],
    });
    const looking = yield* Effect.forkScoped(
      quark.agent.mcp("matter_draw_look", { board, things: [made.api as string] }),
    );
    const { pictures } = yield* quark.until(Page.asks, (state) => state.pictures.length > 0);
    const ask = pictures[0] as (typeof pictures)[number];
    // Only what is around the box is drawn, not the one far off.
    const drawn = ask.things.map((text) => JSON.parse(text).id);
    expect(drawn).toContain(made.api);
    expect(drawn).not.toContain(made.far);
    yield* quark.call(Page.drew, { ask: ask.id, png: PIXEL });
    const answer = yield* Fiber.join(looking);
    expect(answer.content).toContainEqual(
      expect.objectContaining({ type: "image", mimeType: "image/png", data: PIXEL }),
    );
  }),
);

it.effect("a picture is as large as the board, enlarged when small and reduced when big", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder: join(import.meta.dirname, "..") });
    const { id: board } = yield* quark.call(Boards.create, { title: "Launch plan" });
    const scales: number[] = [];
    for (const [index, x] of [0, 300, 1000, 6000].entries()) {
      yield* quark.agent.call(Things.add, {
        board,
        things: [{ ref: "box", kind: "box", at: { x, y: 0 }, size: { w: 200, h: 80 } }],
      });
      const looking = yield* Effect.forkScoped(quark.agent.mcp("matter_draw_look", { board }));
      const { pictures } = yield* quark.until(Page.asks, (state) => state.pictures.length > 0);
      const [ask] = pictures;
      yield* quark.call(Page.drew, { ask: ask?.id as string, png: PIXEL });
      yield* Fiber.join(looking);
      scales[index] = ask?.scale as number;
    }
    // 280, 580, 1,280 and 6,280 long, with the room around them.
    expect(scales).toEqual([2, 800 / 580, 1, 1600 / 6280]);
  }),
);

it.effect("a picture the page doesn't draw fails in time", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* launch;
    yield* standIn(quark);
    yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "api", kind: "box", text: "API" }],
    });
    const looking = yield* Effect.forkScoped(Effect.flip(quark.agent.call(Things.look, { board })));
    yield* quark.until(Page.asks, (state) => state.pictures.length > 0);
    yield* TestClock.adjust("20 seconds");
    expect(yield* Fiber.join(looking)).toMatchObject({ _tag: "PAGE_UNANSWERED" });
    expect((yield* quark.read(Page.asks)).pictures).toEqual([]);
  }),
);

it.effect("add and edit picture what they changed when asked to, and only then", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder: join(import.meta.dirname, "..") });
    const { id: board } = yield* quark.call(Boards.create, { title: "Launch plan" });
    yield* standIn(quark);
    // No picture is asked of the page without `look`, or the call would wait for it.
    const { made, ...rest } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "far", kind: "box", text: "Far", at: { x: 5000, y: 0 } },
        { ref: "title", kind: "text", text: "Old", at: { x: 5000, y: 400 } },
      ],
    });
    expect(rest).toEqual({ arrows: [], elements: [] });
    const [far, title] = [made.far, made.title] as [string, string];

    /** The tool's answer once the page drew, and what it was asked to draw. */
    const seen = (tool: string, input: Record<string, unknown>) =>
      Effect.gen(function* () {
        const acting = yield* Effect.forkScoped(quark.agent.mcp(tool, { board, ...input }));
        const { pictures } = yield* quark.until(Page.asks, (state) => state.pictures.length > 0);
        const ask = pictures[0] as (typeof pictures)[number];
        yield* quark.call(Page.drew, { ask: ask.id, png: PIXEL });
        const { content } = yield* Fiber.join(acting);
        expect(content).toContainEqual(
          expect.objectContaining({ type: "image", mimeType: "image/png", data: PIXEL }),
        );
        const text = (content as { type: string; text?: string }[])[0]?.text ?? "";
        return { text, ask, drawn: ask.things.map((each) => JSON.parse(each) as Stored) };
      });

    const added = yield* seen("matter_draw_add", {
      things: [{ ref: "api", kind: "box", at: { x: 0, y: 0 }, size: { w: 200, h: 80 } }],
      look: true,
    });
    const answer = JSON.parse(added.text) as { made: { api: string }; picture: string };
    const { api } = answer.made;
    expect(answer.picture).toBe("Launch plan, -40,-40 to 240,120, drawn at 200%.");
    expect(added.ask).toMatchObject({ region: { x: -40, y: -40, w: 280, h: 160 }, scale: 2 });
    expect(added.drawn.map(({ id }) => id)).toEqual([api]);

    // Around where the thing went, as the change left it, and not around what it removed.
    const edited = yield* seen("matter_draw_edit", {
      changes: [
        { thing: title, text: "" },
        { thing: api, at: { x: 0, y: 1000 } },
      ],
      look: true,
    });
    expect(edited.text.split("\n")).toEqual([
      "Removed: it had no text left.",
      `${api} box at 0,1000 size 200x80`,
      "Launch plan, -40,960 to 240,1120, drawn at 200%.",
    ]);
    expect(edited.drawn).toMatchObject([{ id: api, y: 1000 }]);

    // What only follows or is joined, far off, isn't shown; a thing named for its words is, whole.
    yield* quark.agent.call(Things.add, { board, arrows: [{ from: api, to: far, text: "to" }] });
    for (const change of [
      { thing: api, at: { x: 0, y: 1100 } },
      { thing: api, text: "API" },
    ]) {
      const { ask } = yield* seen("matter_draw_edit", { changes: [change], look: true });
      expect(ask).toMatchObject({ region: { x: -40, y: 1060, w: 280, h: 160 } });
    }

    const plain = yield* quark.agent.mcp("matter_draw_edit", {
      board,
      changes: [{ thing: far, fill: "red" }],
    });
    expect(plain.content).toHaveLength(1);
    expect(JSON.stringify(plain.content)).not.toContain("drawn at");
  }),
);

it.effect("a change asked to be pictured stays made, and says so, when no picture comes", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const unseen = "The change is made, but Matter's window drew no picture of it.";
    const adding = yield* Effect.forkScoped(
      quark.agent.call(Things.add, {
        board,
        things: [{ ref: "title", kind: "text", text: "Launch" }],
        look: true,
      }),
    );
    yield* quark.until(Page.asks, (state) => state.pictures.length > 0);
    yield* TestClock.adjust("20 seconds");
    const { made, picture } = yield* Fiber.join(adding);
    const title = made.title as string;
    expect(picture).toContain(unseen);
    expect((yield* stored(scene))[title]).toMatchObject({ text: "Launch", isDeleted: false });

    // The page's own code failing is no different to the change.
    const editing = yield* Effect.forkScoped(
      quark.agent.call(Things.edit, {
        board,
        changes: [{ thing: title, stroke: "red" }],
        look: true,
      }),
    );
    const { pictures } = yield* quark.until(Page.asks, (state) => state.pictures.length > 0);
    const ask = pictures[0] as (typeof pictures)[number];
    yield* quark.call(Page.failed, { ask: ask.id, message: "no canvas" });
    expect((yield* Fiber.join(editing)).split("\n").at(-1)).toContain(unseen);
    expect((yield* stored(scene))[title]).toMatchObject({ strokeColor: "#e03131" });

    // Nothing left to picture asks nothing of the page.
    const removed = yield* quark.agent.call(Things.edit, {
      board,
      changes: [{ thing: title, text: "" }],
      look: true,
    });
    expect(removed).toBe(
      "Removed: it had no text left.\nNo picture: nothing of it is left on the board.",
    );
  }),
);

/** The agent's `call`, made while the page measures its text; meanwhile the
 * person drags `thing` 1000 to the right in the window. Answers the call's
 * failure. */
const whileMoved = <A, E>(
  { quark, board, scene }: { quark: Quark; board: string; scene: Scene },
  thing: string,
  call: Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const acting = yield* Effect.forkScoped(Effect.flip(call));
    yield* quark.until(Page.asks, (state) => state.measures.length > 0);
    const before = (yield* stored(scene))[thing] as Stored;
    const theirs = { ...before, x: before.x + 1000, version: before.version + 1, versionNonce: 7 };
    yield* quark.call(BoardScene.commit, { board, things: [JSON.stringify(theirs)] });
    const standing = yield* standIn(quark);
    const failed = yield* Fiber.join(acting);
    yield* Fiber.interrupt(standing);
    return failed;
  });

it.effect("a placement fails THING_CHANGED when what it was placed by moved meanwhile", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    const standing = yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 } },
        { ref: "api", kind: "box", text: "API", at: { x: 0, y: 400 } },
      ],
    });
    yield* Fiber.interrupt(standing);
    const client = made.client as string;
    const api = made.api as string;
    const count = Effect.map(
      stored(scene),
      (things) => Object.values(things).filter(({ isDeleted }) => !isDeleted).length,
    );
    const was = yield* count;
    // Beside a thing: the thing it is beside.
    expect(
      yield* whileMoved(
        { quark, board, scene },
        client,
        quark.agent.call(Things.add, {
          board,
          things: [
            { ref: "gate", kind: "box", text: "Gateway", near: { of: client, side: "right" } },
          ],
        }),
      ),
    ).toMatchObject({ _tag: "THING_CHANGED" });
    expect(yield* count).toBe(was);
    // In free space: the things it keeps clear of.
    expect(
      yield* whileMoved(
        { quark, board, scene },
        api,
        quark.agent.call(Things.add, {
          board,
          things: [{ ref: "cache", kind: "box", text: "Cache" }],
        }),
      ),
    ).toMatchObject({ _tag: "THING_CHANGED" });
    expect(yield* count).toBe(was);
    // A move beside a thing: the thing it goes beside.
    const before = (yield* stored(scene))[api] as Stored;
    expect(
      yield* whileMoved(
        { quark, board, scene },
        client,
        quark.agent.call(Things.edit, {
          board,
          changes: [
            {
              thing: api,
              near: { of: client, side: "below" },
              size: { w: 320, h: 90 },
            },
          ],
        }),
      ),
    ).toMatchObject({ _tag: "THING_CHANGED" });
    expect((yield* stored(scene))[api]).toMatchObject({
      x: before.x,
      y: before.y,
      width: before.width,
    });
  }),
);

it.effect("a text's new words move the arrows bound to it onto its new box", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "title", kind: "text", text: "Hi", at: { x: 0, y: 0 } },
        { ref: "api", kind: "box", text: "API", at: { x: 600, y: -30 } },
      ],
      arrows: [{ from: "title", to: "api" }],
    });
    const title = made.title as string;
    yield* quark.agent.call(Things.edit, {
      board,
      changes: [
        {
          thing: title,
          text: "Hello to everyone reading this board",
        },
      ],
    });
    const things = yield* stored(scene);
    const text = things[title] as Stored;
    const api = things[made.api as string] as Stored;
    const arrow = things[arrows[0] as string] as Stored & { points: [number, number][] };
    const last = arrow.points[arrow.points.length - 1] as [number, number];
    // Its start is at the text's right edge as it is now, not as it was.
    expect(text.width).toBeGreaterThan(150);
    expect(arrow.x).toBeGreaterThanOrEqual(text.x + text.width - 1);
    expect(arrow.x).toBeLessThan(text.x + text.width + 20);
    // Its end is still on the box's left edge.
    expect(arrow.x + last[0]).toBeLessThanOrEqual(api.x + 1);
    expect(arrow.x + last[0]).toBeGreaterThan(api.x - 20);
  }),
);

it.effect("a resized arrow lets go of what it joined, and stays put when those move", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 } },
        { ref: "api", kind: "box", text: "API", at: { x: 600, y: 0 } },
      ],
      arrows: [{ from: "client", to: "api" }],
    });
    const id = arrows[0] as string;
    const api = made.api as string;
    const ends = (arrow: Stored & { points: [number, number][] }) =>
      [arrow.points[0], arrow.points[arrow.points.length - 1]].map((point) => [
        arrow.x + (point?.[0] ?? 0),
        arrow.y + (point?.[1] ?? 0),
      ]);
    const was = (yield* stored(scene))[id] as Stored;
    yield* quark.agent.call(Things.edit, {
      board,
      changes: [
        {
          thing: id,
          size: { w: was.width * 2, h: Math.max(was.height, 1) },
        },
      ],
    });
    type Arrow = Stored & {
      points: [number, number][];
      startBinding: unknown;
      endBinding: unknown;
    };
    const resized = (yield* stored(scene))[id] as Arrow;
    // As the editor resizes a bound arrow: both its ends let go.
    expect(resized.width).toBeCloseTo(was.width * 2, 0);
    expect(resized.startBinding).toBeNull();
    expect(resized.endBinding).toBeNull();
    // The thing it joined moves, and the arrow stays where it was put.
    const before = (yield* stored(scene))[api] as Stored;
    yield* quark.agent.call(Things.edit, {
      board,
      changes: [{ thing: api, at: { x: before.x, y: 500 } }],
    });
    const after = (yield* stored(scene))[id] as Arrow;
    expect(ends(after)).toEqual(ends(resized));
  }),
);

it.effect("a text whose words are all taken away is removed, and the answer says so", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "title", kind: "text", text: "Launch", at: { x: 0, y: 0 } },
        { ref: "api", kind: "box", text: "API", at: { x: 600, y: -30 } },
      ],
      arrows: [{ from: "title", to: "api" }],
    });
    const title = made.title as string;
    const answer = yield* quark.agent.call(Things.edit, {
      board,
      changes: [{ thing: title, text: "  " }],
    });
    expect(answer).not.toContain("Launch");
    expect(answer).toMatch(/^Removed/);
    const things = yield* stored(scene);
    expect(things[title]?.isDeleted).toBe(true);
    // The arrow it held lets go of it, as the editor's own deletion does.
    expect(things[arrows[0] as string]).toMatchObject({ startBinding: null });
    expect(things[made.api as string]?.isDeleted).toBe(false);
  }),
);

type Line = Stored & {
  points: [number, number][];
  startBinding: { elementId: string } | null;
  endBinding: { elementId: string } | null;
};

it.effect("raw lines and pen strokes are made by the editor's code and read in the outline", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, elements } = yield* quark.agent.call(Things.add, {
      board,
      elements: [
        {
          ref: "road",
          id: "mine",
          version: 99,
          type: "line",
          x: 0,
          y: 300,
          points: [
            [0, 0],
            [100, 50],
            [200, 0],
          ],
          strokeColor: "#e03131",
          strokeStyle: "dashed",
        },
        {
          type: "freedraw",
          x: 400,
          y: 300,
          points: [
            [0, 0],
            [10, 4],
            [30, 20],
            [60, 22],
          ],
        },
      ],
    });
    const things = yield* stored(scene);
    const road = things[made.road as string] as Line;
    // A new id and a new thing's version, not the ones given.
    expect(road.id).not.toBe("mine");
    expect(road.version).toBeLessThan(99);
    expect(road).toMatchObject({
      type: "line",
      x: 0,
      y: 300,
      width: 200,
      height: 50,
      strokeColor: "#e03131",
      strokeStyle: "dashed",
      startBinding: null,
    });
    const pen = things[elements[1] as string] as Line;
    // Completed by the editor: its size from its points, its pressure simulated.
    expect(pen).toMatchObject({ type: "freedraw", width: 60, height: 22, simulatePressure: true });
    const outline = yield* quark.agent.call(Things.outline, { board });
    expect(outline).toContain(`${road.id} line at 0,300 size 200x50`);
    expect(outline).toContain(`${pen.id} pen at 400,300 size 60x22`);
  }),
);

it.effect("a raw text labels a raw box, and a raw arrow binds it to what is on the board", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 } }],
    });
    const client = made.client as string;
    const drawn = yield* quark.agent.call(Things.add, {
      board,
      elements: [
        {
          ref: "api",
          type: "rectangle",
          x: 600,
          y: 0,
          width: 120,
          height: 80,
          backgroundColor: "#a5d8ff",
        },
        { type: "text", text: "API gateway", containerId: "api" },
        {
          ref: "call",
          type: "arrow",
          x: 220,
          y: 40,
          points: [
            [0, 0],
            [360, 0],
          ],
          startBinding: { elementId: client },
          endBinding: { elementId: "api" },
        },
      ],
    });
    const things = yield* stored(scene);
    const api = things[drawn.made.api as string] as Stored;
    const label = labelOf(things, api.id) as Stored & { text: string; fontSize: number };
    // Centred in its box as a person's label is, measured by the page.
    expect(label).toMatchObject({ textAlign: "center", verticalAlign: "middle" });
    expect(label.width).toBe(widthOf(label.text, `${label.fontSize}px`));
    expect(api.boundElements).toContainEqual({ type: "text", id: label.id });
    const arrow = things[drawn.made.call as string] as Line;
    expect(arrow.startBinding?.elementId).toBe(client);
    expect(arrow.endBinding?.elementId).toBe(api.id);
    expect(things[client]?.boundElements).toContainEqual({ type: "arrow", id: arrow.id });
  }),
);

it.effect("an arrow or a binding that names a label joins the thing it labels", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    // `add` answers a raw label's id with the rest, so an agent may name it next.
    const first = yield* quark.agent.call(Things.add, {
      board,
      elements: [
        { ref: "api", type: "rectangle", x: 0, y: 0, width: 120, height: 80 },
        { type: "text", text: "API", containerId: "api" },
      ],
    });
    const [api, apiLabel] = first.elements as [string, string];
    const { made, arrows, elements } = yield* quark.agent.call(Things.add, {
      board,
      elements: [
        { ref: "db", type: "rectangle", x: 600, y: 0, width: 120, height: 80 },
        { ref: "dbLabel", type: "text", text: "Store", containerId: "db" },
        {
          type: "arrow",
          x: 0,
          y: 300,
          points: [
            [0, 0],
            [100, 0],
          ],
          endBinding: { elementId: apiLabel },
        },
      ],
      arrows: [{ from: apiLabel, to: "dbLabel" }],
    });
    const things = yield* stored(scene);
    const arrow = things[arrows[0] as string] as Line;
    expect(arrow.startBinding?.elementId).toBe(api);
    expect(arrow.endBinding?.elementId).toBe(made.db);
    expect((things[elements[2] as string] as Line).endBinding?.elementId).toBe(api);
  }),
);

it.effect("a malformed raw element is refused with its line, and nothing is written", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const refused = (element: Record<string, unknown>) =>
      Effect.flip(
        quark.agent.call(Things.add, {
          board,
          things: [{ ref: "a", kind: "box", text: "A" }],
          elements: [{ type: "rectangle", x: 0, y: 0, width: 10, height: 10 }, element as never],
        }),
      );
    const points = yield* refused({
      ref: "bad",
      type: "line",
      points: [
        [0, 0],
        ["a", 1],
      ],
    });
    expect(points).toMatchObject({
      _tag: "ELEMENT_MALFORMED",
      message: 'Element 2 ("bad"): "points" must be [x, y] pairs of numbers.',
    });
    expect(yield* refused({ type: "rectangle", label: { text: "A" } })).toMatchObject({
      message: 'Element 2: a rectangle has no field "label".',
    });
    expect(yield* refused({ type: "image" })).toMatchObject({ _tag: "ELEMENT_MALFORMED" });
    expect(yield* refused({ type: "ellipse", strokeColor: "nope" })).toMatchObject({
      message: 'Element 2: "strokeColor" "nope" is not a colour.',
    });
    expect(yield* refused({ type: "text", text: "Hi", containerId: "nowhere" })).toMatchObject({
      _tag: "THING_GONE",
      thing: "nowhere",
    });
    expect(yield* stored(scene)).toEqual({});
  }),
);

it.effect(
  "a raw field is refused unless it holds what the editor's type does, styles by the editor's own lists",
  () =>
    Effect.gen(function* () {
      const { quark, board, scene } = yield* launch;
      yield* standIn(quark);
      const box = { type: "rectangle", x: 0, y: 0, width: 100, height: 60 };
      const arrow = {
        type: "arrow",
        x: 0,
        y: 0,
        points: [
          [0, 0],
          [100, 0],
        ],
      };
      const malformed: Record<string, unknown>[] = [
        { ...box, fillStyle: "dots" },
        { ...box, strokeStyle: "wavy" },
        { ...box, roundness: { type: 9 } },
        { ...box, opacity: 300 },
        { ...box, locked: "yes" },
        { ...arrow, startArrowhead: "pointy" },
        { ...arrow, endBinding: { elementId: "" } },
        { ...arrow, endBinding: "b" },
        { type: "frame", x: 0, y: 0, width: 300, height: 200, name: 3 },
        { type: "text", x: 0, y: 0, text: "Hi", fontFamily: 4 },
        { type: "text", x: 0, y: 0, text: "Hi", textAlign: "justify" },
      ];
      for (const element of malformed) {
        const refused = yield* Effect.flip(
          quark.agent.call(Things.add, { board, elements: [element as never] }),
        );
        expect(refused, JSON.stringify(element)).toMatchObject({ _tag: "ELEMENT_MALFORMED" });
      }
      expect(yield* stored(scene)).toEqual({});
      // What the editor's lists hold is taken, and the board reads.
      yield* quark.agent.call(Things.add, {
        board,
        elements: [
          { ...box, fillStyle: "cross-hatch", strokeStyle: "dotted", link: null, locked: false },
          { ...arrow, y: 200, startArrowhead: "cardinality_many", endArrowhead: null },
          { type: "frame", x: 400, y: 0, width: 300, height: 200, name: "Plan" },
        ],
      });
      expect(yield* quark.agent.call(Things.outline, { board })).toContain('frame "Plan"');
      // A binding names its thing; the rest of one written as the editor
      // writes it is the board's to work out.
      const { elements } = yield* quark.agent.call(Things.add, {
        board,
        elements: [
          { ...box, ref: "from", y: 600 },
          { ...box, ref: "to", x: 400, y: 600 },
          {
            ...arrow,
            y: 630,
            startBinding: { elementId: "from", mode: "inside", fixedPoint: [0.5, 0.5] },
            endBinding: { elementId: "to", focus: 0, gap: 4 },
          },
        ],
      });
      const things = yield* stored(scene);
      const drawn = things[elements[2] as string] as Line;
      expect(drawn.startBinding?.elementId).toBe(elements[0]);
      expect(drawn.endBinding?.elementId).toBe(elements[1]);
    }),
);

it.effect(
  "a raw element past what a stored thing holds is refused, and the board still opens",
  () =>
    Effect.gen(function* () {
      const { quark, board, scene } = yield* launch;
      yield* standIn(quark);
      const box = { type: "rectangle", x: 0, y: 0, width: 100, height: 60 };
      yield* quark.agent.call(Things.add, { board, elements: [box] });
      // A thing whose text would pass what one thing holds is refused, coded.
      const long = yield* Effect.flip(
        quark.agent.call(Things.add, {
          board,
          elements: [{ ...box, x: 300, link: `https://example.com/${"x".repeat(1_100_000)}` }],
        }),
      );
      expect(long).toMatchObject({ _tag: "THING_TOO_LARGE" });
      expect(Object.keys(yield* stored(scene))).toHaveLength(1);
      // The board opens as it was.
      yield* quark.restart;
      const reopened = yield* quark.follow(BoardScene.scene, { board });
      expect(Object.keys((yield* reopened.until(() => true)).things)).toHaveLength(1);
    }),
);

it.effect("a raw text's words as typed follow from its text, whatever originalText says", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { elements } = yield* quark.agent.call(Things.add, {
      board,
      elements: [{ type: "text", x: 0, y: 0, text: "Hi", originalText: "x".repeat(20_000) }],
    });
    expect((yield* stored(scene))[elements[0] as string]).toMatchObject({
      text: "Hi",
      originalText: "Hi",
    });
  }),
);

it.effect("a turned box turns its label, and the arrows bound to it follow", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 }, size: { w: 120, h: 80 } },
        { ref: "api", kind: "box", text: "API", at: { x: 600, y: -60 }, size: { w: 240, h: 200 } },
      ],
      arrows: [{ from: "client", to: "api" }],
    });
    const api = made.api as string;
    const was = yield* stored(scene);
    const arrowWas = was[arrows[0] as string] as Line;
    const answer = yield* quark.agent.call(Things.edit, {
      board,
      changes: [{ thing: api, angle: Math.PI / 4 }],
    });
    expect(answer).toContain("turned 0.7854 rad (45°)");
    const things = yield* stored(scene);
    const box = things[api] as Stored & { angle: number };
    expect(box.angle).toBeCloseTo(Math.PI / 4);
    expect(box).toMatchObject({ x: 600, y: -60, width: 240, height: 200 });
    expect(labelOf(things, api)).toMatchObject({ angle: box.angle });
    // The arrow still joins it, its end moved onto the turned outline.
    const arrow = things[arrows[0] as string] as Line;
    expect(arrow.endBinding?.elementId).toBe(api);
    const end = (line: Line) => {
      const last = line.points[line.points.length - 1] as [number, number];
      return [line.x + last[0], line.y + last[1]];
    };
    expect(end(arrow)).not.toEqual(end(arrowWas));
    // A frame stays upright, as in the window.
    const { made: framed } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "f", kind: "frame", at: { x: 0, y: 1000 } }],
    });
    expect(
      yield* Effect.flip(
        quark.agent.call(Things.edit, {
          board,
          changes: [{ thing: framed.f as string, angle: 1 }],
        }),
      ),
    ).toMatchObject({ _tag: "DOES_NOT_TURN" });
  }),
);

it.effect("recolouring changes only the colour", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "api", kind: "box", text: "API", at: { x: 0, y: 0 } },
        { ref: "title", kind: "text", text: "Launch", at: { x: 0, y: -100 } },
      ],
    });
    const api = made.api as string;
    const fields = (thing: Stored | undefined) => {
      const { version, versionNonce, updated, ...rest } = thing as Stored & {
        versionNonce: number;
        updated: number;
      };
      return rest;
    };
    const was = yield* stored(scene);
    const label = labelOf(was, api) as Stored;
    yield* quark.agent.call(Things.edit, { board, changes: [{ thing: api, fill: "red" }] });
    let things = yield* stored(scene);
    expect(fields(things[api])).toEqual({ ...fields(was[api]), backgroundColor: "#ffc9c9" });
    expect(things[label.id]).toEqual(was[label.id]);
    yield* quark.agent.call(Things.edit, { board, changes: [{ thing: api, stroke: "#1971c2" }] });
    things = yield* stored(scene);
    expect(fields(things[api])).toEqual({
      ...fields(was[api]),
      backgroundColor: "#ffc9c9",
      strokeColor: "#1971c2",
    });
    // Its label takes the stroke with it, as in the window; nothing else changes.
    expect(fields(things[label.id])).toEqual({ ...fields(was[label.id]), strokeColor: "#1971c2" });
    expect(things[made.title as string]).toEqual(was[made.title as string]);
    // A text has no fill.
    expect(
      yield* Effect.flip(
        quark.agent.call(Things.edit, {
          board,
          changes: [{ thing: made.title as string, fill: "red" }],
        }),
      ),
    ).toMatchObject({ _tag: "TAKES_NO_COLOR", part: "fill" });
  }),
);

it.effect("a text's size and alignment are set as the editor's pickers set them", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "title", kind: "text", text: "Launch", fontSize: 36, textAlign: "center" },
        { ref: "api", kind: "box", text: "Gateway for clients", fontSize: 28, at: { x: 0, y: 0 } },
        { ref: "risk", kind: "note", text: "Rate limits", fontSize: 36 },
        { ref: "e", kind: "ellipse", text: "e", fontSize: 16, size: { w: 30, h: 30 } },
        { ref: "db", kind: "box", at: { x: 600, y: 0 } },
      ],
      arrows: [{ from: "api", to: "db" }],
    });
    let things = yield* stored(scene);
    type Text = Stored & { text: string; fontSize: number; textAlign: string };
    const title = things[made.title as string] as Text;
    expect(title).toMatchObject({ fontSize: 36, textAlign: "center" });
    expect(title.width).toBe(widthOf("Launch", "36px"));
    const label = labelOf(things, made.api as string) as Text;
    expect(label).toMatchObject({ fontSize: 28, textAlign: "center" });
    expect(label.width).toBe(
      Math.max(...label.text.split("\n").map((line) => widthOf(line, "28px"))),
    );
    expect(labelOf(things, made.risk as string)).toMatchObject({ fontSize: 36, baseFontSize: 36 });
    expect(labelOf(things, made.e as string)).toMatchObject({ fontSize: 16 });

    // An arrow's label takes a size as a thing's does.
    const joined = yield* quark.agent.call(Things.add, {
      board,
      arrows: [{ from: made.risk as string, to: made.db as string, text: "slows", fontSize: 36 }],
    });
    const said = labelOf(yield* stored(scene), joined.arrows[0] as string) as Text;
    expect(said).toMatchObject({ text: "slows", fontSize: 36 });
    expect(said.width).toBe(widthOf("slows", "36px"));
    // Without words, and on a frame, a size and alignment are let be.
    const wordless = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "bare", kind: "box", fontSize: 28, textAlign: "left" },
        { ref: "f", kind: "frame", text: "Plan", fontSize: 28, textAlign: "left" },
      ],
      arrows: [{ from: made.risk as string, to: made.db as string, fontSize: 36 }],
    });
    const plain = yield* stored(scene);
    expect(labelOf(plain, wordless.made.bare as string)).toBeUndefined();
    expect(plain[wordless.made.f as string]).toMatchObject({ type: "frame", name: "Plan" });
    expect(labelOf(plain, wordless.arrows[0] as string)).toBeUndefined();

    // Larger on the board: its label re-wraps, its box grows and its arrow follows.
    const box = things[made.api as string] as Stored;
    const before = things[arrows[0] as string] as Line;
    yield* quark.agent.call(Things.edit, {
      board,
      changes: [
        {
          thing: made.api as string,
          fontSize: 36,
          textAlign: "left",
        },
      ],
    });
    things = yield* stored(scene);
    const bigger = labelOf(things, made.api as string) as Text;
    expect(bigger).toMatchObject({ fontSize: 36, textAlign: "left" });
    for (const line of bigger.text.split("\n"))
      expect(widthOf(line, "36px")).toBeLessThanOrEqual(bigger.width);
    const grown = things[made.api as string] as Stored;
    expect(grown.height).toBeGreaterThan(box.height);
    // Aligned left in it: at its left, inside the editor's padding.
    expect(bigger.x).toBe(grown.x + 5);
    expect(things[arrows[0] as string]?.version).toBeGreaterThan(before.version);

    // A text on its own keeps its middle as it grows, as with the editor's picker.
    const middle = title.x + title.width / 2;
    yield* quark.agent.call(Things.edit, {
      board,
      changes: [{ thing: made.title as string, fontSize: 16 }],
    });
    const smaller = (yield* stored(scene))[made.title as string] as Text;
    expect(smaller.width).toBe(widthOf("Launch", "16px"));
    expect(smaller.x + smaller.width / 2).toBeCloseTo(middle);

    // A thing on the board with no words takes no size.
    expect(
      yield* Effect.flip(
        quark.agent.call(Things.edit, {
          board,
          changes: [{ thing: made.db as string, fontSize: 28 }],
        }),
      ),
    ).toMatchObject({ _tag: "TAKES_NO_TEXT" });
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [{ thing: made.api as string, fontSize: 20 }],
      }),
    ).toMatch(/^Restyle the words on /);
  }),
);

it.effect("a thing placed or moved by its centre has its middle there, whatever its measure", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const middle = (thing: Stored | undefined) => {
      const { x, y, width, height } = thing as Stored;
      return { x: x + width / 2, y: y + height / 2 };
    };
    const { made, elements } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "title", kind: "text", text: "Launch plan", at: { x: 500, y: 100, center: true } },
        {
          ref: "api",
          kind: "box",
          text: "A gateway that checks every token",
          size: { w: 120, h: 40 },
          at: { x: 500, y: 400, center: true },
        },
      ],
      elements: [
        {
          type: "line",
          x: 0,
          y: 800,
          points: [
            [0, 0],
            [-200, 100],
          ],
        },
      ],
    });
    let things = yield* stored(scene);
    expect(middle(things[made.title as string])).toEqual({ x: 500, y: 100 });
    // Its box grew to hold its label first.
    expect(things[made.api as string]?.height).toBeGreaterThan(40);
    expect(middle(things[made.api as string])).toEqual({ x: 500, y: 400 });

    yield* quark.agent.call(Things.edit, {
      board,
      changes: [
        {
          thing: made.api as string,
          at: { x: 0, y: 0, center: true },
          size: { w: 300, h: 100 },
        },
      ],
    });
    // A line's middle is the middle of where it is drawn, not of its first point.
    yield* quark.agent.call(Things.edit, {
      board,
      changes: [
        {
          thing: elements[0] as string,
          at: { x: 1000, y: 1000, center: true },
        },
      ],
    });
    things = yield* stored(scene);
    const api = things[made.api as string] as Stored;
    // Resized first, then centred at its new size.
    expect(api.width).toBe(300);
    expect(middle(api)).toEqual({ x: 0, y: 0 });
    expect(labelOf(things, api.id)?.x).toBeGreaterThan(api.x);
    // (as the editor bounds it: its hand-drawn stroke strays a little past its points)
    const line = things[elements[0] as string] as Line;
    expect(Math.abs(line.x - 100 - 1000)).toBeLessThan(2);
    expect(Math.abs(line.y + 50 - 1000)).toBeLessThan(2);
  }),
);

it.effect("a frame takes what lies in it, whatever the order in the call", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    yield* standIn(quark);
    const { made, elements, arrows } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "plan", kind: "frame", text: "Plan", at: { x: 0, y: 0 }, size: { w: 800, h: 600 } },
        { ref: "api", kind: "box", text: "API", at: { x: 50, y: 50 } },
        { ref: "risk", kind: "note", text: "Limits", near: { of: "api", side: "below" } },
        { ref: "out", kind: "box", text: "Outside", at: { x: 900, y: 50 } },
      ],
      elements: [
        { ref: "later", type: "frame", x: 900, y: 600, width: 400, height: 300, name: "Later" },
        {
          ref: "line",
          type: "line",
          x: 950,
          y: 700,
          points: [
            [0, 0],
            [200, 50],
          ],
        },
        { type: "text", text: "Soon", x: 950, y: 800 },
      ],
      arrows: [
        { from: "api", to: "risk" },
        { from: "api", to: "out" },
      ],
    });
    const things = yield* stored(scene);
    const plan = made.plan as string;
    expect(things[made.api as string]?.frameId).toBe(plan);
    expect(things[made.risk as string]?.frameId).toBe(plan);
    expect(things[made.out as string]?.frameId).toBeNull();
    // A label goes with its thing, as the editor puts it, and an arrow drawn
    // inside the frame is in it, as one a person draws there.
    expect(labelOf(things, made.api as string)?.frameId).toBe(plan);
    expect(things[arrows[0] as string]?.frameId).toBe(plan);
    expect(things[arrows[1] as string]?.frameId).toBeNull();
    const later = made.later as string;
    expect(things[made.line as string]?.frameId).toBe(later);
    expect(things[elements[2] as string]?.frameId).toBe(later);
    // Held as the editor holds a frame's things: each below its frame.
    for (const id of [made.api, made.risk, arrows[0], made.line, elements[2]] as string[]) {
      const frame = things[things[id]?.frameId as string] as Stored & { index: string };
      expect((things[id] as Stored & { index: string }).index < frame.index).toBe(true);
    }
  }),
);

it.effect("drawing, turning and recolouring are each said in one line", () =>
  Effect.gen(function* () {
    const { quark, board } = yield* launch;
    yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "api", kind: "box", text: "API", at: { x: 0, y: 0 } }],
    });
    const api = made.api as string;
    const stroke = {
      type: "freedraw",
      points: [
        [0, 0],
        [10, 10],
      ],
    };
    expect(
      yield* quark.agent.describe(Things.add, {
        board,
        elements: [
          {
            type: "line",
            points: [
              [0, 0],
              [10, 0],
            ],
          },
          stroke,
          stroke,
        ],
      }),
    ).toBe("Add a line and 2 pen strokes to Launch plan");
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [{ thing: api, angle: Math.PI / 4 }],
      }),
    ).toBe("Turn API");
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [{ thing: api, size: { w: 300, h: 90 } }],
      }),
    ).toBe("Resize API");
    expect(
      yield* quark.agent.describe(Things.edit, { board, changes: [{ thing: api, fill: "red" }] }),
    ).toBe("Colour API red");
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [
          {
            thing: api,
            text: "Gateway",
            stroke: "blue",
            fill: "red",
          },
        ],
      }),
    ).toBe("Write Gateway on API and colour it red and blue");
    // An addition's styling isn't said: the line counts what it adds.
    expect(
      yield* quark.agent.describe(Things.add, {
        board,
        things: [{ ref: "db", kind: "box", text: "Store", color: "green" }],
        elements: [
          { type: "rectangle", x: 0, y: 300, width: 100, height: 60, backgroundColor: "red" },
        ],
      }),
    ).toBe("Add 2 boxes to Launch plan");
    // A thing no longer there leaves the approval with the tool's title.
    expect(
      yield* quark.agent.describe(Things.edit, {
        board,
        changes: [{ thing: "nowhere", text: "Hi" }],
      }),
    ).toBeUndefined();
  }),
);

it.effect("a raw element bound to a thing that moved meanwhile fails THING_CHANGED", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    const standing = yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "client", kind: "box", text: "Client", at: { x: 0, y: 0 } }],
    });
    yield* Fiber.interrupt(standing);
    const client = made.client as string;
    const was = Object.keys(yield* stored(scene)).length;
    expect(
      yield* whileMoved(
        { quark, board, scene },
        client,
        quark.agent.call(Things.add, {
          board,
          elements: [
            { type: "text", text: "Note", x: 0, y: 300 },
            {
              type: "arrow",
              x: 400,
              y: 300,
              points: [
                [0, 0],
                [-100, -200],
              ],
              endBinding: { elementId: client },
            },
          ],
        }),
      ),
    ).toMatchObject({ _tag: "THING_CHANGED" });
    expect(Object.keys(yield* stored(scene)).length).toBe(was);
  }),
);

it.effect("an arrow read the things it joins: one moved meanwhile, it fails", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    const standing = yield* standIn(quark);
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "api", kind: "box", text: "API", at: { x: 600, y: 0 } },
        { ref: "road", kind: "box", at: { x: 0, y: 0 } },
      ],
    });
    yield* Fiber.interrupt(standing);
    const road = made.road as string;
    const was = yield* stored(scene);
    expect(
      yield* whileMoved(
        { quark, board, scene },
        road,
        quark.agent.call(Things.add, {
          board,
          arrows: [{ from: road, to: made.api as string, text: "calls" }],
        }),
      ),
    ).toMatchObject({ _tag: "THING_CHANGED" });
    expect(Object.keys(yield* stored(scene))).toEqual(Object.keys(was));
  }),
);

/** A 1×1 PNG. */
const PIXEL =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

it.effect("an arrow to what no arrow attaches to is refused by name, with nothing written", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    const { made, arrows, elements } = yield* quark.agent.call(Things.add, {
      board,
      things: [
        { ref: "a", kind: "box", at: { x: 0, y: 0 } },
        { ref: "b", kind: "box", at: { x: 600, y: 0 } },
      ],
      arrows: [{ from: "a", to: "b" }],
      elements: [
        {
          type: "line",
          x: 0,
          y: 300,
          points: [
            [0, 0],
            [100, 0],
          ],
        },
        {
          type: "freedraw",
          x: 0,
          y: 400,
          points: [
            [0, 0],
            [100, 9],
          ],
        },
      ],
    });
    const was = yield* stored(scene);
    const a = made.a as string;
    for (const [end, type] of [
      [elements[0], "line"],
      [elements[1], "freedraw"],
      [arrows[0], "arrow"],
    ] as [string, string][])
      for (const [from, to] of [
        [a, end],
        [end, a],
      ] as [string, string][])
        expect(
          yield* Effect.flip(
            quark.agent.call(Things.add, {
              board,
              things: [{ ref: "c", kind: "box" }],
              arrows: [
                { from: a, to: "c" },
                { from, to },
              ],
            }),
          ),
        ).toMatchObject({
          _tag: "ELEMENT_MALFORMED",
          problem: `Arrow 2 ("${from}" to "${to}"): an arrow doesn't bind to ${type === "arrow" ? "an" : "a"} ${type}. End one beside it instead, as an element with no binding there.`,
        });
    expect(yield* stored(scene)).toEqual(was);
  }),
);

it.effect("a ref used twice and an unknown colour are refused in plain words", () =>
  Effect.gen(function* () {
    const { quark, board, scene } = yield* launch;
    const { made } = yield* quark.agent.call(Things.add, {
      board,
      things: [{ ref: "a", kind: "box" }],
    });
    const was = yield* stored(scene);
    const box = { ref: "b", kind: "box" as const };
    const twice = yield* Effect.exit(
      quark.agent.call(Things.add, { board, things: [box, { ...box, ref: "c" }, box] }),
    );
    expect(String(twice)).toContain('the ref "b" is used twice: give each thing a ref of its own');
    for (const refused of [
      yield* Effect.exit(
        quark.agent.call(Things.edit, {
          board,
          changes: [{ thing: made.a as string, fill: "light blue" }],
        }),
      ),
      yield* Effect.exit(
        quark.agent.call(Things.add, { board, things: [{ ...box, color: "light blue" }] }),
      ),
    ]) {
      expect(String(refused)).toMatch(
        /"light blue" is not a colour Draw knows: give a palette name \(black, .*\) or a CSS colour/,
      );
      expect(String(refused)).not.toContain("<filter>");
    }
    expect(yield* stored(scene)).toEqual(was);
  }),
);
