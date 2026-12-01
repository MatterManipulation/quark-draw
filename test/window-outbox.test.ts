// The outbox across boards and computers, without the editor: what each
// computer has out, what each board's entry holds, and how a send's outcome
// is handled. The kit's lasting call waits for its computer by itself.
import { afterEach, expect, test } from "vitest";
import { outbox } from "../ui/outbox.js";
import { emptyLane, revisions } from "../ui/scene.js";

const thing = (id: string, version: number) => ({ id, version, versionNonce: version });
const text = (each: object) => JSON.stringify(each);
const FULL = { message: "This board is full." };

type Commit = Parameters<typeof outbox.put>[3];
type Lasted = Awaited<ReturnType<Commit>>;
const kept: Lasted = { outcome: "answered", ok: true, value: { lost: [] } };
const failing = (problem: { message: string }): Lasted => ({
  outcome: "answered",
  ok: false,
  problem,
});
const matter = (outcome: "notRun" | "unknown", message: string) =>
  ({ outcome, problem: { code: "X", message } }) as unknown as Lasted;

/** A computer's commit as its lasting call gives it: each call waits until
 * the test answers it. */
function computer() {
  const calls: { input: Parameters<Commit>[0]; answer: (ran: Lasted) => Promise<void> }[] = [];
  const commit: Commit = (input) =>
    new Promise((resolve) => {
      calls.push({
        input,
        answer: async (ran) => {
          resolve(ran);
          // Its answer is taken, and the next batch sent.
          await new Promise((done) => setTimeout(done, 0));
        },
      });
    });
  return { calls, commit };
}

afterEach(() => outbox.reset());

test("one batch is out at a time for each computer, across its boards, beside another computer's", async () => {
  const mac = computer();
  const tower = computer();
  outbox.put("mac", "plans", [thing("note", 2)], mac.commit);
  outbox.put("mac", "sketch", [thing("stove", 2)], mac.commit);
  outbox.put("tower", "plans", [thing("note", 3)], tower.commit);
  expect(mac.calls.map(({ input }) => input.board)).toEqual(["plans"]);
  expect(tower.calls.map(({ input }) => input.board)).toEqual(["plans"]);
  await mac.calls[0]?.answer(kept);
  expect(mac.calls[1]?.input).toEqual({ board: "sketch", things: [text(thing("stove", 2))] });
});

test("a board's entry goes once nothing waits and nothing shows it", async () => {
  const mac = computer();
  const release = outbox.show("mac", "plans");
  outbox.saw(
    "mac",
    "plans",
    revisions({ note: text(thing("note", 1)), box: text(thing("box", 1)) }),
  );
  outbox.put("mac", "plans", [thing("note", 2)], mac.commit);
  await mac.calls[0]?.answer(kept);
  // Shown: what the store holds stays known.
  expect([...outbox.lane("mac", "plans").known.keys()]).toEqual(["note", "box"]);
  release();
  expect(outbox.lane("mac", "plans")).toBe(emptyLane);
});

test("a board nothing shows keeps what its store refused, said", async () => {
  const mac = computer();
  const release = outbox.show("mac", "plans");
  outbox.put("mac", "plans", [thing("note", 2)], mac.commit);
  await mac.calls[0]?.answer(failing(FULL));
  release();
  const lane = outbox.lane("mac", "plans");
  expect(lane.failed).toEqual({ message: FULL.message, guidance: undefined });
  expect([...lane.waiting.keys()]).toEqual(["note"]);
});

test("a deleted board's entry goes, failure and all, and another computer's list never ends it", async () => {
  const mac = computer();
  outbox.listed("mac", ["plans", "sketch"]);
  outbox.put("mac", "plans", [thing("note", 2)], mac.commit);
  await mac.calls[0]?.answer(failing(FULL));
  outbox.listed("tower", []);
  expect(outbox.lane("mac", "plans").failed).toBeDefined();
  outbox.listed("mac", ["sketch"]);
  expect(outbox.lane("mac", "plans")).toBe(emptyLane);
});

test("a board deleted while its batch is out: a late answer changes nothing but frees the next batch", async () => {
  const mac = computer();
  outbox.listed("mac", ["plans", "sketch"]);
  outbox.put("mac", "plans", [thing("note", 2)], mac.commit);
  outbox.listed("mac", ["sketch"]);
  expect(outbox.lane("mac", "plans")).toBe(emptyLane);
  outbox.put("mac", "sketch", [thing("stove", 2)], mac.commit);
  await mac.calls[0]?.answer({ outcome: "answered", ok: true, value: { lost: ["note"] } });
  expect(outbox.lane("mac", "plans")).toBe(emptyLane);
  expect(mac.calls[1]?.input.board).toBe("sketch");
});

test("an answer whose outcome is unknown is sent again once, and said if it is unknown again", async () => {
  const mac = computer();
  outbox.put("mac", "plans", [thing("note", 2)], mac.commit);
  await mac.calls[0]?.answer(matter("unknown", "Draw stopped under it."));
  expect(mac.calls).toHaveLength(2);
  expect(mac.calls[1]?.input).toEqual(mac.calls[0]?.input);
  await mac.calls[1]?.answer(matter("unknown", "Draw stopped under it."));
  expect(mac.calls).toHaveLength(2);
  expect(outbox.lane("mac", "plans").failed?.message).toBe("Draw stopped under it.");
});

test("a send that surely didn't run is said, with Try saving again", async () => {
  const mac = computer();
  outbox.put("mac", "plans", [thing("note", 2)], mac.commit);
  await mac.calls[0]?.answer(matter("notRun", "Draw there was updated."));
  expect(mac.calls).toHaveLength(1);
  expect(outbox.lane("mac", "plans").failed?.message).toBe("Draw there was updated.");
  outbox.retry("mac", "plans");
  expect(mac.calls).toHaveLength(2);
});
