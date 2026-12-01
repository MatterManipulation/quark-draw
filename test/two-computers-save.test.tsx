// @vitest-environment jsdom
// A board saved from any device: each edit goes with its computer's lasting
// call (`useLastingCall`), which waits for that computer, from a queue that
// sends for itself; the Controller only answers what the backend asks of
// the page. Two computers, each holding a board, the
// Mac's page showing the Tower's: nothing drawn on one is ever written to,
// or opened from, the other's.
import "./editor/setup";

import type { ExcalidrawElement, FractionalIndex } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  type TestProblem,
  testClient,
  testFailure,
  testPeers,
  testWindowPort,
} from "@matter/testing";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { createElement, Suspense } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { BoardScene, Boards, Page } from "../src/service.js";

/** How long a wait lasts before Matter's waiting line shows (the kit's `useShownWait`). */
const WAIT_SHOWN_AFTER_MS = 400;

import { kept, readThing } from "../src/things.js";
import ui from "../ui/index.js";
import { outbox } from "../ui/outbox.js";
import { box as unplaced } from "./editor/fixtures";

/** Every editor drawn, in the order it opened. */
const editors = vi.hoisted(() => [] as ExcalidrawImperativeAPI[]);
vi.mock("@excalidraw/excalidraw", async (importOriginal) => {
  const real = await importOriginal<typeof import("@excalidraw/excalidraw")>();
  const Excalidraw = (props: Parameters<typeof real.Excalidraw>[0]) =>
    createElement(real.Excalidraw, {
      ...props,
      onInitialize: (api: ExcalidrawImperativeAPI) => {
        editors.push(api);
        props.onInitialize?.(api);
      },
    });
  return { ...real, Excalidraw };
});
// The page's own work (fonts, pictures), stood in for at its edge.
vi.mock("../ui/pageAsks.js", () => ({
  measure: async () => [[31]],
  draw: async () => "data:image/png;base64,",
}));

afterEach(() => {
  cleanup();
  outbox.reset();
  editors.length = 0;
});

const box = (id: string, at = "a0"): ExcalidrawElement => ({
  ...unplaced(id),
  index: at as FractionalIndex,
});

/** One computer's Draw holding board `board` with `drawn` on it. Each commit
 * is answered by `answer` when it says, after the store kept it (it may
 * have run), else kept by the backend's own rule (`kept`). */
function computer(
  board: string,
  drawn: ExcalidrawElement,
  failure?: () => TestProblem | undefined,
) {
  const stored = new Map([[drawn.id, JSON.stringify(drawn)]]);
  const commits: string[][] = [];
  const publish = () =>
    port.set(
      BoardScene.scene,
      { things: Object.fromEntries(stored), selected: [], shown: { things: [], asks: 0 } },
      { board },
    );
  const port = testWindowPort();
  port.on(BoardScene.commit, ({ things }) => {
    commits.push(things.map((each) => (JSON.parse(each) as ExcalidrawElement).id));
    const lost: string[] = [];
    for (const text of things) {
      const thing = readThing(text);
      if (!thing) continue;
      const now = stored.get(thing.id);
      const which = kept(thing, now === undefined ? undefined : readThing(now));
      if (which === "stored") lost.push(thing.id);
      if (which === "sent") stored.set(thing.id, text);
    }
    const problem = failure?.();
    if (problem) throw testFailure(problem);
    return { lost };
  });
  port.set(Boards.state, {
    boards: [{ id: board, title: "Plans", at: "2026-11-21T09:00:00.000Z", things: 1 }],
  });
  port.set(Page.asks, { measures: [], pictures: [] });
  publish();
  return { ...port, port, commits, stored, publish };
}

const { Controller, View } = ui;
if (!Controller || !View) throw new Error("Draw has a Controller and a window");
const Window = View;

/** The Mac's own window of its Matter: its Controller, on the Mac's run. */
const macController = (mac: ReturnType<typeof computer>) =>
  render(
    mac.window(
      <Suspense>
        <Controller client={testClient()} />
      </Suspense>,
    ).element,
  );

/** A window at board `board` of the first computer given. */
async function windowOn(computers: Parameters<typeof testPeers>[0], board: string) {
  const before = editors.length;
  const peers = testPeers(computers);
  const drawn = render(
    peers.window(
      <Suspense>
        <Window client={testClient()} />
      </Suspense>,
      { at: { view: "board", params: { id: board } } },
    ).element,
  );
  await waitFor(() => {
    if (editors.length === before) throw new Error("The board has not opened");
  });
  await settle();
  return {
    editor: editors[editors.length - 1] as ExcalidrawImperativeAPI,
    close: drawn.unmount,
    peers,
  };
}
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));

/** The person draws a box `id` on the board an editor shows. */
async function draws(editor: ExcalidrawImperativeAPI, id: string) {
  await act(async () =>
    editor.updateScene({
      elements: [...editor.getSceneElementsIncludingDeleted(), box(id, "a1")],
    }),
  );
  await settle();
  await settle();
}

const shows = (editor: ExcalidrawImperativeAPI) =>
  editor
    .getSceneElements()
    .map((each) => each.id)
    .sort();

test.each([
  ["another ID", "logs"],
  ["the same ID", "plans"],
])(
  "drawn on the Tower's board in the Mac's page and closed with its commit held, the Tower gets the edit and the Mac nothing (%s)",
  async (_, board) => {
    const mac = computer("plans", box("mac-box"));
    const tower = computer(board, box("tower-box"));
    const release = tower.hold(BoardScene.commit);
    macController(mac);
    const { editor, close } = await windowOn(
      [
        { name: "tower", port: tower.port, here: false },
        { name: "mac", port: mac.port, here: true },
      ],
      board,
    );
    expect(shows(editor)).toEqual(["tower-box"]);
    await draws(editor, "drawn-on-tower");
    close();
    await act(async () => release());
    await settle();
    expect(tower.commits.flat()).toContain("drawn-on-tower");
    expect(tower.stored.has("drawn-on-tower")).toBe(true);
    expect(mac.commits).toEqual([]);
  },
);

test("what waits to be sent for the Mac's board never opens on the Tower's board of the same ID", async () => {
  const mac = computer("plans", box("mac-box"));
  const tower = computer("plans", box("tower-box"));
  const release = mac.hold(BoardScene.commit);
  macController(mac);
  const mine = await windowOn([{ name: "mac", port: mac.port, here: true }], "plans");
  await draws(mine.editor, "drawn-on-mac");
  const theirs = await windowOn(
    [
      { name: "tower", port: tower.port, here: false },
      { name: "mac", port: mac.port, here: true },
    ],
    "plans",
  );
  expect(shows(theirs.editor)).toEqual(["tower-box"]);
  await act(async () => release());
  await settle();
  expect(mac.commits.flat()).toContain("drawn-on-mac");
  expect(tower.commits.flat()).not.toContain("drawn-on-mac");
});

test("a save made while the Tower is away waits, and goes by itself when it is back, the board closed", async () => {
  const tower = computer("plans", box("tower-box"));
  const mac = computer("plans", box("mac-box"));
  macController(mac);
  const { editor, close, peers } = await windowOn(
    [
      { name: "tower", port: tower.port, here: false },
      { name: "mac", port: mac.port, here: true },
    ],
    "plans",
  );
  const back = peers.away("tower");
  await draws(editor, "drawn-while-away");
  expect(tower.commits).toEqual([]);
  close();
  await act(async () => back());
  await settle();
  expect(tower.commits).toEqual([["drawn-while-away"]]);
  expect(tower.stored.has("drawn-while-away")).toBe(true);
  expect(mac.commits).toEqual([]);
});

test("a commit that may have run is sent again once, and the store keeps the same copy once", async () => {
  let first = true;
  const tower = computer("plans", box("tower-box"), () => {
    if (!first) return undefined;
    first = false;
    // Kept by the store, but its answer never came.
    return {
      code: "UNEXPECTED",
      message: "Something went wrong.",
      detail: { mayHaveRun: true },
    };
  });
  const { editor } = await windowOn([{ name: "tower", port: tower.port, here: true }], "plans");
  await draws(editor, "maybe");
  const copy = tower.stored.get("maybe");
  await settle();
  expect(tower.commits).toEqual([["maybe"], ["maybe"]]);
  expect(tower.stored.get("maybe")).toBe(copy);
  expect(outbox.lane("tower", "plans").waiting.size).toBe(0);
});

test("the Mac's own board saves with no Controller mounted, as from a browser page of the Mac or a phone", async () => {
  const mac = computer("plans", box("mac-box"));
  const { editor } = await windowOn([{ name: "mac", port: mac.port, here: false }], "plans");
  await draws(editor, "drawn-on-a-phone");
  expect(mac.commits.flat()).toContain("drawn-on-a-phone");
});

test("what the backend asks of the page is answered by the Controller alone, never by a window", async () => {
  const mac = computer("plans", box("mac-box"));
  mac.set(Page.asks, {
    measures: [{ id: "m1", fonts: [{ font: "20px Excalifont", texts: ["API"] }] }],
    pictures: [],
  });
  await windowOn([{ name: "mac", port: mac.port, here: true }], "plans");
  expect(mac.calls.filter(({ member }) => member === "measured")).toEqual([]);
  macController(mac);
  await settle();
  expect(mac.calls.filter(({ member }) => member === "measured")).toHaveLength(1);
});

test("a board says it isn't saved on its computer yet while what was drawn hasn't reached it, past a blink", async () => {
  const tower = computer("plans", box("tower-box"));
  const release = tower.hold(BoardScene.commit);
  await windowOn([{ name: "tower", port: tower.port, here: true }], "plans");
  const said = () => document.querySelector(".draw-said")?.textContent ?? "";
  await draws(editors[0] as ExcalidrawImperativeAPI, "unsent");
  // Matter's waiting line shows once a wait has lasted its delay.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await act(async () => vi.advanceTimersByTimeAsync(WAIT_SHOWN_AFTER_MS));
    expect(said()).toContain("Not saved on tower yet.");
    await act(async () => release());
    await act(async () => vi.advanceTimersByTimeAsync(WAIT_SHOWN_AFTER_MS * 2));
    expect(said()).not.toContain("Not saved on tower yet.");
  } finally {
    vi.useRealTimers();
  }
});

test("a board changed while its computer is away says it waits to save there, and saves by itself once it is back", async () => {
  const tower = computer("plans", box("tower-box"));
  const { editor, peers } = await windowOn(
    [{ name: "tower", port: tower.port, here: true }],
    "plans",
  );
  const said = () => document.querySelector(".draw-said")?.textContent ?? "";
  const back = peers.away("tower");
  await draws(editor, "drawn-while-away");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await act(async () => vi.advanceTimersByTimeAsync(WAIT_SHOWN_AFTER_MS));
    expect(said()).toContain("Waiting to save on tower.");
    expect(said()).not.toContain("Not saved on tower yet.");
    await act(async () => back());
    await act(async () => vi.advanceTimersByTimeAsync(WAIT_SHOWN_AFTER_MS * 2));
    expect(tower.commits).toEqual([["drawn-while-away"]]);
    expect(said()).not.toContain("Waiting to save on tower.");
  } finally {
    vi.useRealTimers();
  }
});
