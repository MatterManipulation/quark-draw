// @vitest-environment jsdom
// A board's small picture in the hand's list: read only while its row is in view and the list
// shows, let go once drawn, and read again only when the board changed. jsdom draws no canvas,
// so the editor's export is stood in for.
import { testFrame, testWindowPort } from "@matter/testing";
import { SidebarLayout } from "@matter/ui";
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Board, BoardScene } from "../src/service.js";
import { BoardPicture } from "../ui/BoardPicture.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@excalidraw/excalidraw/scene/export", () => ({
  exportScene: async () => document.createElement("canvas"),
}));

/** Says whether the row is in view, as the page's own observer would. */
let inView: (is: boolean) => Promise<void>;
beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(seen: (entries: readonly { isIntersecting: boolean }[]) => void) {
        inView = (isIntersecting) => act(async () => seen([{ isIntersecting }]));
      }
      observe() {}
      disconnect() {}
    },
  );
});

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const plans: Board = { id: "plans", title: "Plans", at: "2026-11-13T09:00:00.000Z", things: 1 };
const note = { id: "note", type: "rectangle", version: 1, versionNonce: 1, index: "a0" };
const scene = () => ({
  things: { note: JSON.stringify({ ...note, x: 0, y: 0, width: 40, height: 20 }) },
  selected: [],
  shown: { things: [], asks: 0 },
});

async function list() {
  const run = testWindowPort();
  run.set(BoardScene.scene, scene(), { board: "plans" });
  const frame = testFrame({ hand: true });
  const node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
  const show = (board: Board) =>
    act(async () =>
      root?.render(
        run.window(
          frame.wrap(
            <Suspense>
              <SidebarLayout sidebar={<BoardPicture board={board} />}>
                <div />
              </SidebarLayout>
            </Suspense>,
          ),
        ).element,
      ),
    );
  await show(plans);
  return {
    show,
    reads: () => run.follows.filter((each) => each.member === "scene").length,
    following: () => run.following(BoardScene.scene).length,
    drawn: () => node.querySelector(".draw-picture canvas") !== null,
  };
}

test("a board is read as its row comes into view, and let go once its picture is drawn", async () => {
  const { reads, following, drawn } = await list();
  expect(reads()).toBe(0);
  await inView(true);
  await vi.waitFor(() => expect(following()).toBe(0));
  expect([reads(), drawn()]).toEqual([1, true]);
  // Seen again unchanged, it is the picture there was.
  await inView(false);
  await inView(true);
  expect([reads(), drawn()]).toEqual([1, true]);
});

test("a board changed since is read again, once its row is in view", async () => {
  const { show, reads, following } = await list();
  await inView(true);
  await vi.waitFor(() => expect(following()).toBe(0));
  await inView(false);
  await show({ ...plans, at: "2026-11-13T10:00:00.000Z" });
  expect(reads()).toBe(1);
  await inView(true);
  expect(reads()).toBe(2);
  await vi.waitFor(() => expect(following()).toBe(0));
});
