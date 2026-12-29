// What crosses between a board's places and its store, without the editor
// (`ui/scene.ts`): newest wins, by the backend's rule.
import { describe, expect, test, vi } from "vitest";
import { COMMIT_MOST, SELECTED_MOST, THING_MAX } from "../src/service.js";
import {
  answered,
  emptyLane,
  heard,
  type Lane,
  opening,
  put,
  readThing,
  retry,
  revisions,
  selection,
  take,
} from "../ui/scene.js";

const thing = (id: string, version: number, extra: Record<string, unknown> = {}) => ({
  id,
  version,
  versionNonce: version,
  ...extra,
});
const text = (each: object) => JSON.stringify(each);
const DISK = { message: "Draw couldn't save this." };
/** The lane once it heard a state holding `things`. */
const holding = (lane: Lane, things: Record<string, string>) => heard(lane, revisions(things));

/** The next batch of `lane`, which must have one. */
const next = (lane: Lane) => {
  const out = take(lane, "plans");
  if (!out.batch) throw new Error("a batch");
  return { lane: out.lane, batch: out.batch };
};
const sent = (lane: Lane) => [...next(lane).batch.sent.keys()];

describe("what a place puts in the outbox", () => {
  test("each copy that beats the store's and what waits, as its text when put", () => {
    const touched = thing("note", 2);
    let lane = put(emptyLane, [touched, thing("box", 1)]);
    // The editor's object changing afterwards changes nothing put.
    (touched as { version: number }).version = 9;
    lane = put(lane, [thing("box", 2), thing("note", 1)]);
    expect([...lane.waiting.values()].map((each) => each.text)).toEqual([
      text(thing("note", 2)),
      text(thing("box", 2)),
    ]);
    expect(put(lane, [thing("box", 2)])).toBe(lane);
  });

  test("a copy the store holds or beats stays out", () => {
    const lane = holding(emptyLane, {
      held: text(thing("held", 2)),
      ahead: text(thing("ahead", 5)),
    });
    expect(put(lane, [thing("held", 2), thing("ahead", 3)])).toBe(lane);
    // The same version with the lower nonce beats the store's.
    expect([...put(lane, [thing("held", 2, { versionNonce: 1 })]).waiting.keys()]).toEqual([
      "held",
    ]);
  });

  test("a deletion of a thing the store never had stays out", () => {
    expect(put(emptyLane, [thing("gone", 2, { isDeleted: true })])).toBe(emptyLane);
    const queued = put(emptyLane, [thing("made", 1)]);
    expect([...put(queued, [thing("made", 2, { isDeleted: true })]).waiting.keys()]).toEqual([
      "made",
    ]);
  });

  test("a thing past THING_MAX, counted in code points, stays out and is named until it fits", () => {
    const huge = thing("huge", 1, { text: "x".repeat(THING_MAX) });
    const lane = put(emptyLane, [thing("small", 2), huge]);
    expect([...lane.waiting.keys()]).toEqual(["small"]);
    expect([...lane.tooLarge.keys()]).toEqual(["huge"]);
    expect(put(lane, [thing("small", 2), huge])).toBe(lane);
    expect(put(lane, [thing("huge", 2)]).tooLarge.size).toBe(0);
    // Each emoji is one code point and two UTF-16 units.
    const emoji = thing("emoji", 1, { text: "😀".repeat(THING_MAX / 2 - 100) });
    expect(put(emptyLane, [emoji]).tooLarge.size).toBe(0);
  });
});

describe("what goes next", () => {
  test("at most COMMIT_MOST things, removals first, one batch out at a time", () => {
    const stored = { gone: text(thing("gone", 1)) };
    const many = Array.from({ length: COMMIT_MOST + 1 }, (_, i) => thing(`t${i}`, i + 1));
    const lane = put(holding(emptyLane, stored), [...many, thing("gone", 2, { isDeleted: true })]);
    const first = next(lane);
    expect(first.batch.things).toHaveLength(COMMIT_MOST);
    expect([...first.batch.sent.keys()].slice(0, 2)).toEqual(["gone", "t0"]);
    expect(take(first.lane, "plans").batch).toBeUndefined();
    const kept = answered(first.lane, first.batch, { kind: "kept", lost: [] });
    expect(sent(kept)).toEqual([`t${COMMIT_MOST - 1}`, `t${COMMIT_MOST}`]);
  });

  test("nothing waiting sends nothing", () => {
    expect(take(emptyLane, "plans")).toEqual({ lane: emptyLane, batch: undefined });
  });
});

describe("what an answer keeps", () => {
  test("kept: what was sent is known and leaves the outbox, unless a newer copy was put since", () => {
    const out = next(put(emptyLane, [thing("a", 2), thing("b", 2)]));
    const after = answered(put(out.lane, [thing("b", 3)]), out.batch, { kind: "kept", lost: [] });
    expect(after.known.get("a")).toEqual({ version: 2, nonce: 2 });
    expect([...after.waiting.values()].map((each) => each.text)).toEqual([text(thing("b", 3))]);
    expect(after.sending).toBeUndefined();
  });

  test("lost: that revision is never sent again; a later one is", () => {
    const out = next(put(holding(emptyLane, { a: text(thing("a", 1)) }), [thing("a", 3)]));
    const after = answered(out.lane, out.batch, { kind: "kept", lost: ["a"] });
    expect(after.waiting.size).toBe(0);
    expect(put(after, [thing("a", 3)])).toBe(after);
    expect(sent(put(after, [thing("a", 4)]))).toEqual(["a"]);
  });

  test("a failed send: everything stays, and the next change or a retry sends it again", () => {
    const out = next(put(emptyLane, [thing("a", 2)]));
    const failed = answered(out.lane, out.batch, { kind: "failed", problem: DISK });
    expect(failed.failed).toEqual(DISK);
    expect(take(failed, "plans").batch).toBeUndefined();
    expect(sent(put(failed, [thing("b", 1)]))).toEqual(["a", "b"]);
    expect(sent(retry(failed))).toEqual(["a"]);
  });

  test("cut off: everything stays and nothing is said", () => {
    const out = next(put(emptyLane, [thing("a", 2)]));
    const cut = answered(out.lane, out.batch, { kind: "cut" });
    expect(cut.failed).toBeUndefined();
    expect(sent(cut)).toEqual(["a"]);
  });
});

describe("what a state brings", () => {
  test("the store's copies are known by version and nonce, and never go back", () => {
    const lane = holding(emptyLane, { a: text(thing("a", 2, { versionNonce: 8 })) });
    expect(lane.known.get("a")).toEqual({ version: 2, nonce: 8 });
    expect(holding(lane, { a: text(thing("a", 1)) })).toBe(lane);
  });

  test("a purged thing keeps its version: a copy it beats leaves, a newer one goes", () => {
    let lane = put(emptyLane, [thing("gone", 2), thing("kept", 2)]);
    const purged = { id: "gone", type: "rectangle", version: 99, versionNonce: 5, isDeleted: true };
    lane = holding(lane, { gone: text(purged), kept: text(thing("kept", 1)) });
    expect([...lane.waiting.keys()]).toEqual(["kept"]);
    expect(put(lane, [thing("gone", 3)])).toBe(lane);
    expect([...put(lane, [thing("gone", 100)]).waiting.keys()]).toEqual(["kept", "gone"]);
  });

  test("text that isn't an element, or names another id, is left out", () => {
    const things = { bad: "{", other: text(thing("not-other", 1)), fine: text(thing("fine", 2)) };
    expect([...revisions(things).keys()]).toEqual(["fine"]);
    expect(readThing('{"id":"x","version":3}')).toBeUndefined();
  });
});

describe("revisions after a state already read", () => {
  test("are those of a fresh read: changed, added, gone, unreadable and readable again", () => {
    const states: Record<string, string>[] = [
      {},
      { a: text(thing("a", 1)), b: text(thing("b", 1)), bad: "{" },
      { a: text(thing("a", 2)), b: text(thing("b", 1)), bad: "{" },
      { a: text(thing("a", 2)), c: text(thing("c", 1)), bad: text(thing("bad", 1)) },
      { a: "{", c: text(thing("not-c", 1)) },
      { a: text(thing("a", 1)), b: text(thing("b", 1)) },
    ];
    let last = { things: {}, revisions: revisions({}) };
    for (const things of states) {
      last = { things, revisions: revisions(things, last) };
      expect(last.revisions).toEqual(revisions(things));
    }
  });

  test("parse only what changed", () => {
    const things = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [`t${i}`, text(thing(`t${i}`, 1))]),
    );
    const last = { things, revisions: revisions(things) };
    const parse = vi.spyOn(JSON, "parse");
    revisions({ ...things, t7: text(thing("t7", 2)) }, last);
    const parsed = parse.mock.calls.length;
    parse.mockRestore();
    expect(parsed).toBe(1);
  });
});

test("an editor opens with what is stored, in the board's order, and what the outbox holds that beats it", () => {
  const stored = {
    stove: text(thing("stove", 4, { index: "a1" })),
    note: text(thing("note", 2, { index: "a0" })),
  };
  const lane = put(emptyLane, [
    thing("note", 3, { index: "a0" }),
    thing("stove", 1, { index: "a1" }),
    thing("box", 1, { index: "a0V" }),
  ]);
  expect(opening(stored, lane)).toEqual([
    thing("note", 3, { index: "a0" }),
    thing("box", 1, { index: "a0V" }),
    thing("stove", 4, { index: "a1" }),
  ]);
});

test("the selection sent: the chosen ids in a stable order, at most SELECTED_MOST", () => {
  expect(selection({ b: true, a: true, c: false })).toEqual(["a", "b"]);
  const many = Object.fromEntries(
    Array.from({ length: SELECTED_MOST + 5 }, (_, i) => [`id${String(i).padStart(4, "0")}`, true]),
  );
  expect(selection(many)).toHaveLength(SELECTED_MOST);
});
