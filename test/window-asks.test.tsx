// @vitest-environment jsdom
// The Controller answering what the backend asks of the page, each ask by
// its own call: measured, drawn, or failed with what went wrong; nothing for
// an ask that went before it was done. jsdom has no canvas or fonts, so the
// page's work (`ui/pageAsks.ts`) is stood in for at its edge.
import { testClient, testWindowPort } from "@matter/testing";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { Boards, type Measure, Page, type Picture } from "../src/service.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Each piece of page work, waiting until the test settles it. */
const work = vi.hoisted(() => {
  const pending: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = [];
  const next = () =>
    new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
    });
  return { pending, next };
});
vi.mock("../ui/pageAsks.js", () => ({ measure: work.next, draw: work.next }));

/** The Controller as Matter mounts it, bound to the quark by `defineUi`. */
let Controller: NonNullable<typeof import("../ui/index.js")["default"]["Controller"]>;
beforeAll(async () => {
  const ui = (await import("../ui/index.js")).default;
  if (!ui.Controller) throw new Error("Draw has a Controller");
  Controller = ui.Controller;
});

let root: Root | undefined;
let node: HTMLDivElement | undefined;
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  node?.remove();
  root = undefined;
  work.pending.splice(0);
});

const measureAsk: Measure = { id: "m1", fonts: [{ font: "20px Excalifont", texts: ["API"] }] };
const pictureAsk: Picture = {
  id: "p1",
  things: [],
  region: { x: 0, y: 0, w: 10, h: 10 },
  scale: 1,
};

async function mount(asks: { measures: Measure[]; pictures: Picture[] }) {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [] });
  run.set(Page.asks, asks);
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  await act(async () => root?.render(run.window(<Controller client={testClient()} />).element));
  return run;
}

const answers = (run: ReturnType<typeof testWindowPort>) =>
  run.calls.filter(({ member }) => ["measured", "drew", "failed"].includes(member));

test("each ask is answered by its own call, a failure with what the page said", async () => {
  const run = await mount({ measures: [measureAsk], pictures: [pictureAsk] });
  expect(work.pending).toHaveLength(2);
  await act(async () => {
    work.pending[0]?.resolve([[31]]);
    work.pending[1]?.reject(new Error("no canvas"));
  });
  expect(answers(run)).toEqual([
    { service: "page", member: "measured", input: { ask: "m1", widths: [[31]] } },
    { service: "page", member: "failed", input: { ask: "p1", message: "no canvas" } },
  ]);
});

test("an ask that went before it was done is answered by nothing", async () => {
  const run = await mount({ measures: [measureAsk], pictures: [] });
  // Its time ran out: the backend took it away.
  await act(async () => run.set(Page.asks, { measures: [], pictures: [] }));
  await act(async () => work.pending[0]?.resolve([[31]]));
  expect(answers(run)).toEqual([]);
});
