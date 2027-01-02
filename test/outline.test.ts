// The outline: a board as the text an agent reads, from the editor's things
// as stored, and its pages.
import * as Result from "effect/Result";
import { expect, it } from "vitest";
import { boardOf, regionOf } from "../src/making.js";
import { OUTLINE_BYTES, outline } from "../src/outline.js";

const thing = (fields: Record<string, unknown>) =>
  JSON.stringify({
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    frameId: null,
    boundElements: null,
    ...fields,
  });

const texts = (...things: string[]) =>
  Object.fromEntries(things.map((text) => [JSON.parse(text).id, text]));

it("says the board's name, its selection, a line per thing and per arrow, labels on their things", () => {
  const board = boardOf(
    texts(
      thing({
        id: "f1",
        type: "frame",
        name: "Launch",
        index: "a0",
        x: -20,
        y: -20,
        width: 700,
        height: 300,
      }),
      thing({
        id: "api",
        type: "rectangle",
        index: "a1",
        x: 10.4,
        y: 20.6,
        width: 200,
        height: 80,
        frameId: "f1",
        boundElements: [
          { type: "text", id: "api-label" },
          { type: "arrow", id: "r1" },
        ],
      }),
      thing({
        id: "api-label",
        type: "text",
        index: "a2",
        containerId: "api",
        originalText: "API\ngateway",
        text: "API\ngateway",
      }),
      thing({
        id: "n1",
        type: "stickynote",
        index: "a3",
        x: 300,
        boundElements: [{ type: "arrow", id: "r1" }],
      }),
      thing({ id: "pen", type: "freedraw", index: "a4", x: 5, y: 400, width: 30, height: 12 }),
      thing({ id: "pic", type: "image", index: "a5", x: 900, y: 0 }),
      thing({
        id: "r1",
        type: "arrow",
        index: "a6",
        x: 210,
        y: 60,
        points: [
          [0, 0],
          [90, 0],
        ],
        startBinding: { elementId: "api" },
        endBinding: { elementId: "n1" },
        boundElements: [{ type: "text", id: "r1-label" }],
      }),
      thing({
        id: "r1-label",
        type: "text",
        index: "a7",
        containerId: "r1",
        originalText: "calls",
        text: "calls",
      }),
      thing({
        id: "r2",
        type: "arrow",
        index: "a8",
        x: 0,
        y: 500,
        points: [
          [0, 0],
          [40, 10],
        ],
        startBinding: null,
        endBinding: { elementId: "pic" },
      }),
      thing({ id: "gone", type: "rectangle", index: "a9", isDeleted: true }),
    ),
  );
  expect(outline(board, { id: "b1", title: "Launch plan" }, ["api", "api-label", "nowhere"])).toBe(
    [
      'Board "Launch plan" (b1): 7 things.',
      "Selected: api",
      'f1 frame "Launch" at -20,-20 size 700x300',
      'api box "API\\ngateway" at 10,21 size 200x80 in f1',
      "n1 note at 300,0 size 100x50",
      "pen pen at 5,400 size 30x12",
      "pic picture at 900,0 size 100x50",
      'r1 arrow api -> n1 "calls"',
      "r2 arrow (0,500) -> pic",
    ].join("\n"),
  );
});

it("pages a board past the answer's bound at whole lines, and goes on from where it stopped", () => {
  const many = Array.from({ length: 2_000 }, (_, at) =>
    thing({
      id: `t${at}`,
      type: "text",
      index: `a${String(at).padStart(5, "0")}`,
      containerId: null,
      originalText: `Item ${at} `.repeat(4),
    }),
  );
  const board = boardOf(texts(...many));
  const seen: string[] = [];
  let from: string | undefined;
  for (let page = 0; page < 10; page++) {
    const text = outline(board, { id: "b2", title: "Big" }, [], from) as string;
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(OUTLINE_BYTES + 200);
    const lines = text.split("\n");
    const more = /^More: read the outline again with from "(.+)"\.$/.exec(lines.at(-1) ?? "");
    seen.push(
      ...lines.filter((line) => /^t\d+ /.test(line)).map((line) => line.split(" ")[0] as string),
    );
    if (!more) break;
    from = more[1];
  }
  // Every thing once, in the board's order, over more than one page.
  expect(from).toBeDefined();
  expect(seen).toEqual(many.map((_, at) => `t${at}`));
  // An id no longer on the board answers nothing to page from.
  expect(outline(board, { id: "b2", title: "Big" }, [], "nowhere")).toBeUndefined();
});

it("names each thing by the shortest start of its id no other has, all of it where another goes on from it", () => {
  const ids = ["abcd", "abcdefgh", "abcdefxy", "wxyz0123", "pq"];
  const board = boardOf(
    texts(
      ...ids.map((id, at) =>
        thing({ id, type: "rectangle", index: `a${at}`, x: at * 1000, frameId: "wxyz0123" }),
      ),
      thing({ id: "wxyz9999", type: "rectangle", isDeleted: true }),
    ),
  );
  const lines = (outline(board, { id: "b3", title: "Ids" }, ["abcdefxy"]) as string).split("\n");
  expect(lines[1]).toBe("Selected: abcdefx");
  expect(lines.slice(2).map((line) => line.split(" ")[0])).toEqual([
    "abcd",
    "abcdefg",
    "abcdefx",
    // Longer, so as not to be taken for the deleted one.
    "wxyz0",
    "pq",
  ]);
  expect(lines[2]).toMatch(/ in wxyz0$/);
  const xOf = (id: string) => Result.getOrThrow(regionOf(board, [id]))?.x;
  // A whole id wins over the start of another.
  expect(["abcd", "abcdefx", "wxyz0", "pq"].map(xOf)).toEqual([0, 2000, 3000, 4000]);
  // A start that was the deleted one's stands for nothing now.
  expect(Result.isFailure(regionOf(board, ["wxyz"]))).toBe(true);
});

it("says a thing's colours by the names edit takes, and nothing for a new thing's own", () => {
  const colours = (type: string, backgroundColor: string, strokeColor: string) => {
    const points = [
      [0, 0],
      [100, 50],
    ];
    const one = thing({ id: "it", type, backgroundColor, strokeColor, points, containerId: null });
    return outline(boardOf(texts(one)), { id: "b4", title: "Colours" }, [])
      ?.split("\n")[2]
      ?.replace(/^it \w+ (at 0,0 size 100x50|\(0,0\) -> \(100,50\))/, "");
  };
  expect(colours("rectangle", "transparent", "#1e1e1e")).toBe("");
  expect(colours("rectangle", "#a5d8ff", "#e03131")).toBe(" blue ink red");
  expect(colours("ellipse", "#1971c2", "#A5D8FF")).toBe(" #1971c2 ink #a5d8ff");
  expect(colours("diamond", "rgb(1, 2, 3)", "#1e1e1e")).toBe(" #010203");
  expect(colours("stickynote", "#ffdf6b", "#1e1e1e")).toBe("");
  expect(colours("stickynote", "#ffec99", "#1e1e1e")).toBe(" yellow");
  expect(colours("text", "transparent", "#2f9e44")).toBe(" ink green");
  expect(colours("arrow", "transparent", "#e03131")).toBe(" ink red");
  expect(colours("line", "#a5d8ff", "#e03131")).toBe(" ink red");
  expect(colours("frame", "transparent", "#bbb")).toBe("");
});
