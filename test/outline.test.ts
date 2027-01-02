// The outline: a board as the text an agent reads, from the editor's things
// as stored, and its pages.
import { expect, it } from "vitest";
import { boardOf } from "../src/making.js";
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
