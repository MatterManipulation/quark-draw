// What the tools agents draw with take and refuse, each refusal in words an
// agent can act on, and what their published JSON Schema leaves out.
import { expect, it } from "@effect/vitest";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import {
  ADD_MOST,
  CHANGE_MOST,
  COLORS,
  COORDINATE,
  ERASE_MOST,
  SIZE_MOST,
  TEXT_MOST,
  Things,
} from "../src/service.js";

type Members = Record<string, { input: Schema.Struct.Fields }>;
const { members } = (Things as unknown as Record<symbol, { members: Members }>)[
  Symbol.for("matter.service")
] as { members: Members };
const inputOf = (tool: string) =>
  Schema.Struct(members[tool]?.input ?? {}) as unknown as Schema.Codec<unknown>;
/** Why `tool` refuses `input` given for a board, or nothing when it takes it. */
const refusal = (tool: string, input: object) => {
  const read = Schema.decodeUnknownResult(inputOf(tool), { onExcessProperty: "error" })({
    board: "plan",
    ...input,
  });
  return Result.isFailure(read) ? read.failure.message : undefined;
};
const thing = (fields: object) => ({ things: [{ ref: "a", ...fields }] });
const box = (fields: object) => thing({ kind: "box", ...fields });
const item = { quark: "terminal", kind: "session", id: "one" };
const tile = (fields: object) => thing({ item, ...fields });
const change = (fields: object) => ({ changes: [{ thing: "a", ...fields }] });
const arrow = (fields: object) => ({ arrows: [{ from: "a", to: "b", ...fields }] });
const many = <T>(count: number, each: (index: number) => T) =>
  Array.from({ length: count }, (_, index) => each(index));
const boxes = (count: number) => many(count, (index) => ({ ref: `${index}`, kind: "box" }));

it.each<[string, string, object]>([
  ["nothing but a board", "add", {}],
  ["empty lists", "add", { things: [], arrows: [], elements: [] }],
  [
    "every kind",
    "add",
    {
      things: ["box", "ellipse", "diamond", "note", "text", "frame"].map((kind) => ({
        ref: kind,
        kind,
      })),
    },
  ],
  [
    "every field of a shape",
    "add",
    box({
      text: "A",
      at: { x: 0, y: 0, center: true },
      near: { of: "b", side: "left" },
      size: { w: 1, h: SIZE_MOST },
      color: "grape",
      fontSize: 28,
      textAlign: "right",
    }),
  ],
  ["a CSS colour", "add", box({ color: "#e03131" })],
  [
    "every field of a live item",
    "add",
    tile({ at: { x: 0, y: 0 }, near: { of: "b", side: "above" }, size: { w: 9, h: 9 } }),
  ],
  ["the farthest place", "add", box({ at: { x: -COORDINATE, y: COORDINATE } })],
  ["the longest text, in code points", "add", box({ text: "😀".repeat(TEXT_MOST) })],
  ["the longest ids", "add", arrow({ from: "😀".repeat(256) })],
  ["a sized label on an arrow", "add", arrow({ text: "calls", fontSize: 16 })],
  [
    "the most of each",
    "add",
    {
      things: boxes(ADD_MOST),
      arrows: many(ADD_MOST, () => ({ from: "0", to: "1" })),
      elements: many(ADD_MOST, () => ({ type: "line" })),
    },
  ],
  ["words taken away", "edit", change({ text: "", stroke: "red", fill: "transparent" })],
  ["a turn", "edit", change({ near: { of: "b", side: "below" }, angle: -9 })],
  ["a size without words", "add", box({ text: " ", fontSize: 20 })],
  ["an arrow's size without words", "add", arrow({ fontSize: 20 })],
  [
    "the most changes",
    "edit",
    { changes: many(CHANGE_MOST, (index) => ({ thing: `${index}`, text: "A" })) },
  ],
  ["the most ids", "erase", { things: many(ERASE_MOST, String) }],
  ["the whole board", "look", {}],
  ["the whole board", "show", {}],
])("takes %s (%s)", (_, tool, input) => {
  expect(refusal(tool, input)).toBeUndefined();
});

const EITHER = "Give a thing either a `kind` or a live `item`";
const OWNER = "A live item takes no `text`, `color`, `fontSize` or `textAlign`: its owner draws it";
const notColour = (color: string) =>
  `"${color}" is not a colour Draw knows: give a palette name (${COLORS.join(", ")}) or a CSS colour`;
const FAR = `Give a number from -${COORDINATE} to ${COORDINATE}`;
const LARGE = `Give a number from 1 to ${SIZE_MOST}`;
const REF = "Give a `ref` of 1 to 32 ASCII characters";
const MANY = "Give at most 200 in one call";
const NONE = "Name at least one thing";
const LONG = `Give at most ${TEXT_MOST} characters`;

it.each<[string, string, object, string, string]>([
  ["neither kind nor item", "add", thing({ text: "A" }), EITHER, '["things"][0]'],
  ["both kind and item", "add", tile({ kind: "box" }), EITHER, '["things"][0]'],
  ["an item with text", "add", tile({ text: "" }), OWNER, '["things"][0]'],
  ["an item with a colour", "add", tile({ color: "red" }), OWNER, '["things"][0]'],
  ["an item with a text size", "add", tile({ fontSize: 20 }), OWNER, '["things"][0]'],
  ["an item with an alignment", "add", tile({ textAlign: "left" }), OWNER, '["things"][0]'],
  [
    "an unknown colour",
    "add",
    box({ color: "light blue" }),
    notColour("light blue"),
    '["things"][0]["color"]',
  ],
  [
    "a colour too long",
    "add",
    box({ color: `rgb(0,0,0${" ".repeat(64)})` }),
    "Give at most 64 characters",
    '["things"][0]["color"]',
  ],
  [
    "a text too long",
    "add",
    box({ text: "a".repeat(TEXT_MOST + 1) }),
    LONG,
    '["things"][0]["text"]',
  ],
  [
    "a place too far",
    "add",
    box({ at: { x: COORDINATE + 1, y: 0 } }),
    FAR,
    '["things"][0]["at"]["x"]',
  ],
  ["a size of nothing", "add", box({ size: { w: 0, h: 9 } }), LARGE, '["things"][0]["size"]["w"]'],
  [
    "a size too large",
    "add",
    box({ size: { w: 9, h: SIZE_MOST + 1 } }),
    LARGE,
    '["things"][0]["size"]["h"]',
  ],
  ["a ref too long", "add", box({ ref: "a".repeat(33) }), REF, '["things"][0]["ref"]'],
  [
    "a ref used twice",
    "add",
    { things: [...boxes(1), ...boxes(1)] },
    'the ref "0" is used twice: give each thing a ref of its own',
    '["things"]',
  ],
  [
    "an item without an id",
    "add",
    thing({ item: { ...item, id: "" } }),
    "Give the item's `id` as `matter_gluons` names it",
    '["things"][0]["item"]["id"]',
  ],
  ["too many things", "add", { things: boxes(ADD_MOST + 1) }, MANY, '["things"]'],
  [
    "too many arrows",
    "add",
    { arrows: many(ADD_MOST + 1, () => ({ from: "a", to: "b" })) },
    MANY,
    '["arrows"]',
  ],
  ["too many elements", "add", { elements: many(ADD_MOST + 1, () => ({})) }, MANY, '["elements"]'],
  [
    "an arrow from no id",
    "add",
    arrow({ from: "" }),
    "Give an id: this one is empty",
    '["arrows"][0]["from"]',
  ],
  [
    "an id too long",
    "add",
    arrow({ to: "a".repeat(257) }),
    "Give at most 256 characters",
    '["arrows"][0]["to"]',
  ],
  [
    "an unknown colour",
    "edit",
    change({ stroke: "nope" }),
    notColour("nope"),
    '["changes"][0]["stroke"]',
  ],
  [
    "a text too long",
    "edit",
    change({ text: "a".repeat(TEXT_MOST + 1) }),
    LONG,
    '["changes"][0]["text"]',
  ],
  [
    "a place too far",
    "edit",
    change({ at: { x: 0, y: -COORDINATE - 1 } }),
    FAR,
    '["changes"][0]["at"]["y"]',
  ],
  ["no changes", "edit", { changes: [] }, "Give at least one change", '["changes"]'],
  [
    "a change of nothing",
    "edit",
    change({}),
    "Say what to change about this thing: its text, colour, place, size or turn.",
    '["changes"][0]',
  ],
  [
    "too many changes",
    "edit",
    { changes: many(CHANGE_MOST + 1, () => ({ thing: "a", text: "A" })) },
    MANY,
    '["changes"]',
  ],
  ["no ids", "erase", { things: [] }, NONE, '["things"]'],
  ["no ids", "look", { things: [] }, NONE, '["things"]'],
  ["too many ids", "show", { things: many(ERASE_MOST + 1, String) }, MANY, '["things"]'],
])("refuses %s (%s), and says only that", (_, tool, input, says, where) => {
  expect(refusal(tool, input)).toBe(`${says}\n  at ${where}`);
});

it.each<[string, string, object]>([
  ["an unknown kind", "add", thing({ kind: "arrow" })],
  ["a field no thing has", "add", box({ colour: "red" })],
  ["a field no item has", "add", tile({ angle: 1 })],
  ["an item's title", "add", thing({ item: { ...item, title: "One" } })],
  ["an item's malformed kind", "add", thing({ item: { ...item, kind: "A kind" } })],
  ["a thing without a ref", "add", { things: [{ kind: "box" }] }],
  ["an unknown text size", "add", box({ text: "A", fontSize: 18 })],
  ["a side it doesn't know", "edit", change({ near: { of: "b", side: "under" } })],
  ["a turn that is no number", "edit", change({ angle: "1" })],
])("refuses %s (%s)", (_, tool, input) => {
  expect(refusal(tool, input)).toBeDefined();
});

it("the published schema keeps what an agent must know and leaves the far limits out", () => {
  const published = (tool: string) =>
    JSON.stringify(Schema.toJsonSchemaDocument(inputOf(tool)).schema);
  const add = published("add");
  for (const tool of ["add", "edit", "erase"])
    // A new board's title alone says how long it may be.
    expect(published(tool).replace('"maxLength":120', "")).not.toMatch(
      /"(minimum|maximum|minLength|maxLength|minItems)"|anyOf/,
    );
  expect(add).toContain("bronze, or any CSS colour");
  expect(add).toContain("A `ref` of this call, or an id on the board");
  expect(add).toContain("draw skill");
  // `edit` has no refs to name.
  expect(published("edit")).not.toContain("`ref`");
  for (const tool of ["look", "show", "erase"]) expect(published(tool)).toContain('"maxItems":200');
});
