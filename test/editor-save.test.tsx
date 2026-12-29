// @vitest-environment jsdom
// Saving with the real editor: the quark's own board (a held board in a
// pane, or two on one page) and Controller on Matter's test port, whose
// commits a small store answers by the backend's own rule (`kept`,
// `src/things.ts`) and publishes as the backend does. Newest wins on the same
// thing; `DESIGN.md` says what that costs.
// `test/README.md` says how the editor runs here.
import "./editor/setup";

import { getTransformHandles, newFrameElement } from "@excalidraw/element";
import type { ExcalidrawElement, FractionalIndex } from "@excalidraw/element/types";
import { restoreElements } from "@excalidraw/excalidraw";
import App from "@excalidraw/excalidraw/components/App";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { testClient, testWindowPort } from "@matter/testing";
import { render, waitFor } from "@testing-library/react";
import { createElement, Suspense, useCallback } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { BoardScene, Boards, Page } from "../src/service.js";
import { kept, readThing } from "../src/things.js";
import ui from "../ui/index.js";
import { outbox } from "../ui/outbox.js";
import { labelledBox, box as unplaced, text as unplacedText } from "./editor/fixtures";
import { act, fireEvent, openText, pointer, screen, typeText } from "./editor/harness";

/** Every editor drawn, by the order it opened: the board's own API, as a
 * place's code holds it. */
const editors = vi.hoisted(() => [] as ExcalidrawImperativeAPI[]);
vi.mock("@excalidraw/excalidraw", async (importOriginal) => {
  const real = await importOriginal<typeof import("@excalidraw/excalidraw")>();
  const Excalidraw = (props: Parameters<typeof real.Excalidraw>[0]) => {
    // The same function while the board gives the same one, so the editor
    // redraws here only when it would in the window.
    const { onInitialize } = props;
    const initialized = useCallback(
      (api: ExcalidrawImperativeAPI) => {
        editors.push(api);
        onInitialize?.(api);
      },
      [onInitialize],
    );
    return createElement(real.Excalidraw, { ...props, onInitialize: initialized });
  };
  return { ...real, Excalidraw };
});

afterEach(() => {
  outbox.reset();
  editors.length = 0;
});

// Stored things carry their place in the board's order, as the editor writes them.
const box = (id = "box", at = "a0") => ({ ...unplaced(id), index: at as FractionalIndex });
const text = () => ({ ...unplacedText(), index: "a0" as FractionalIndex });
type Thing = ExcalidrawElement;

/** A store of one board, `plans`, answering commits as the backend does,
 * and the board held in `held` with the Controller beside it. */
async function open(things: readonly Thing[], held: "pane" | "preview" = "pane") {
  const stored = new Map(things.map((each) => [each.id, JSON.stringify(each)]));
  const sent: { things: Thing[]; lost: string[] }[] = [];
  const run = testWindowPort();
  run.on(BoardScene.commit, ({ things: texts }) => {
    const parsed = texts.map((each) => JSON.parse(each) as Thing);
    const lost: string[] = [];
    for (const each of texts) {
      const thing = readThing(each);
      if (!thing) throw new Error("the window sends the editor's things");
      const now = stored.get(thing.id);
      const which = kept(thing, now === undefined ? undefined : readThing(now));
      if (which === "stored") lost.push(thing.id);
      if (which === "sent") stored.set(thing.id, each);
    }
    sent.push({ things: parsed, lost });
    publish();
    return { lost };
  });
  const publish = () =>
    run.set(
      BoardScene.scene,
      { things: Object.fromEntries(stored), selected: [], shown: { things: [], asks: 0 } },
      { board: "plans" },
    );
  run.set(Boards.state, {
    boards: [{ id: "plans", title: "Launch plans", at: "2026-11-13T09:00:00.000Z", things: 1 }],
  });
  run.set(Page.asks, { measures: [], pictures: [] });
  publish();
  const Held = ui.gluons?.["held-board"];
  const Controller = ui.Controller;
  if (!Held || !Controller) throw new Error("Draw holds boards and sends what changed");
  render(
    run.window(
      <Suspense>
        <Controller client={testClient()} />
        <Held id="plans" place={held} framed={false} open={() => {}} client={testClient()} />
      </Suspense>,
    ).element,
  );
  await waitFor(() => {
    if (!screen.queryByText("Drawing board") || editors.length === 0)
      throw new Error("The editor has not opened");
  });
  await settle();
  return {
    sent,
    /** The store's copy of `id`, as it holds it. */
    stored: (id: string) => {
      const now = stored.get(id);
      return now === undefined ? undefined : (JSON.parse(now) as Thing);
    },
    canvas: screen.getAllByText("Drawing board")[0] as HTMLElement,
    /** Another's change, kept by the store, and its state published. */
    elsewhere: async (copy: Thing) => {
      stored.set(copy.id, JSON.stringify(copy));
      await act(async () => publish());
    },
  };
}

/** The place's editor. */
const place = () => {
  const api = editors[0];
  if (!api) throw new Error("the board is shown");
  return api;
};
/** What a place shows of `id`. */
const shown = (id: string) =>
  place()
    .getSceneElementsIncludingDeleted()
    .find((each) => each.id === id);
/** Where a point of the board is on screen: the board opens scrolled to its content. */
const at = (x: number, y: number): [number, number] => {
  const { scrollX, scrollY, zoom } = place().getAppState();
  return [(x + scrollX) * zoom.value, (y + scrollY) * zoom.value];
};
/** Lets the Controller's sends and their answers run. */
const settle = () => act(async () => new Promise<void>((done) => setTimeout(done, 0)));
/** The ids of each commit sent, in order. */
const commits = (sent: readonly { things: Thing[] }[]) =>
  sent.map((each) => each.things.map((thing) => thing.id));

/** The person presses on the box to choose it, and lets go. */
const choose = async (canvas: HTMLElement, x = 350, y = 150) => {
  await pointer(canvas, "down", ...at(x, y));
  await pointer(canvas, "up", ...at(x, y));
};

test.each(["Escape", "textarea blur"])(
  "typing is sent once, with the finished words, when the text closes by %s",
  async (close) => {
    const { sent, canvas, stored } = await open([text()]);
    const textarea = await openText(canvas, ...at(303, 110));
    await typeText(textarea, "half");
    // A style change while the text is open is a finished change carrying the half-typed words.
    fireEvent.click(screen.getByRole("button", { name: "Stroke: Red" }));
    await typeText(textarea, "finished words");
    await settle();
    expect(sent).toEqual([]);
    await act(async () => {
      if (close === "Escape") fireEvent.keyDown(textarea, { key: "Escape" });
      else textarea.blur();
    });
    await settle();
    expect(commits(sent)).toEqual([["text"]]);
    expect(stored("text")).toMatchObject({ originalText: "finished words" });
  },
);

test("an agent's change to the text being typed waits; the words, closed last, win", async () => {
  const { sent, canvas, stored, elsewhere } = await open([text()]);
  const textarea = await openText(canvas, ...at(303, 110));
  await typeText(textarea, "mine");
  const before = stored("text") as Thing;
  await elsewhere({
    ...before,
    strokeColor: "#e03131",
    version: before.version + 1,
    versionNonce: 1,
  });
  expect(textarea.value).toBe("mine");
  await typeText(textarea, "my words");
  await act(async () => fireEvent.keyDown(textarea, { key: "Escape" }));
  await settle();
  expect(commits(sent)).toEqual([["text"]]);
  expect(stored("text")).toMatchObject({ originalText: "my words" });
});

test("an arrow-key nudge is saved", async () => {
  const { stored, canvas } = await open([box()]);
  await choose(canvas);
  await act(async () => {
    fireEvent.keyDown(canvas, { key: "ArrowRight", code: "ArrowRight" });
    fireEvent.keyUp(canvas, { key: "ArrowRight", code: "ArrowRight" });
  });
  await settle();
  expect(stored("box")).toMatchObject({ x: 301 });
});

test("a state of the store that changes nothing shown doesn't redraw the editor", async () => {
  const { elsewhere } = await open([box()]);
  const redraws = vi.spyOn(App.prototype, "render");
  await elsewhere(box());
  await settle();
  expect(redraws).not.toHaveBeenCalled();
  // One that does is drawn.
  await elsewhere({ ...box(), x: 340, version: 9 });
  expect(shown("box")).toMatchObject({ x: 340 });
  expect(redraws).toHaveBeenCalled();
  redraws.mockRestore();
});

test("another's change, taken while nothing is under way, is not sent back", async () => {
  const { sent, elsewhere } = await open([box()]);
  await elsewhere({ ...box(), x: 340, version: 9 });
  await settle();
  expect(shown("box")).toMatchObject({ x: 340 });
  expect(sent).toEqual([]);
});

test("a drag is saved when it ends: a copy arriving meanwhile is taken, and the release wins over it", async () => {
  const original = box();
  const { sent, stored, canvas, elsewhere } = await open([original]);
  const other = { ...original, strokeColor: "#e03131", version: 7, versionNonce: 37 };
  await pointer(canvas, "down", ...at(350, 150));
  await pointer(canvas, "move", ...at(380, 150));
  await elsewhere(other);
  expect(shown("box")).toMatchObject({ strokeColor: "#e03131" });
  await pointer(canvas, "move", ...at(400, 150));
  await settle();
  expect(sent).toEqual([]);
  await pointer(canvas, "up", ...at(400, 150));
  await settle();
  expect(commits(sent)).toEqual([["box"]]);
  expect(stored("box")).toMatchObject({ x: 350, strokeColor: "#e03131" });
  expect(shown("box")).toEqual(stored("box"));
});

test("a copy that beats a resize under way shows once the resize ends, and is not sent back", async () => {
  const original = box();
  const { sent, stored, canvas, elsewhere } = await open([original]);
  await choose(canvas);
  await pointer(canvas, "down", ...handle("se"));
  await pointer(canvas, "move", ...at(440, 230));
  // Many changes ahead of the resize: it wins whole.
  const other = { ...original, x: 600, y: 300, version: 90, versionNonce: 37 };
  await elsewhere(other);
  expect(shown("box")).toMatchObject({ x: 300, y: 100 });
  await pointer(canvas, "move", ...at(460, 250));
  await pointer(canvas, "up", ...at(460, 250));
  await settle();
  expect(shown("box")).toMatchObject({ x: 600, y: 300, width: 100, version: 90 });
  expect(sent).toEqual([]);
  expect(stored("box")).toEqual(other);
});

test("opening a board restacks nothing, bumps no version and sends nothing", async () => {
  const [container, label, arrow] = labelledBox() as [Thing, Thing, Thing];
  const frame = { ...newFrameElement({ x: 0, y: 400, width: 400, height: 300 }), id: "frame" };
  // As the editor wrote them: once through its own restore.
  const things = restoreElements(
    [
      container,
      label,
      arrow,
      { ...frame, index: "a5" as FractionalIndex },
      { ...box("child", "a6"), x: 50, y: 450, frameId: "frame" },
      { ...text(), id: "free", x: 600, y: 600, index: "a7" as FractionalIndex },
    ] as Thing[],
    null,
    { repairBindings: true },
  ) as Thing[];
  // The store gives them in another order than the board's.
  const { sent } = await open([...things].reverse());
  await settle();
  expect(
    place()
      .getSceneElementsIncludingDeleted()
      .map((each) => [each.id, each.index, each.version, each.versionNonce]),
  ).toEqual(things.map((each) => [each.id, each.index, each.version, each.versionNonce]));
  expect(sent).toEqual([]);
});

/** The centre of `handle` of `id`'s frame, on screen, once it is selected. */
const handle = (name: "se", id = "box"): [number, number] => {
  const found = shown(id);
  if (!found) throw new Error(`${id} is on the board`);
  const [x, y, width, height] =
    getTransformHandles(
      found,
      place().getAppState().zoom,
      window.h.scene.getNonDeletedElementsMap(),
    )[name] ?? [];
  if (x === undefined || y === undefined || width === undefined || height === undefined)
    throw new Error(`${id} shows its ${name} handle`);
  return at(x + width / 2, y + height / 2);
};

test("a board to look at is whole at the size it is laid out at, whatever it is shown at", async () => {
  // Shown 1000 by 800 (`test/editor/setup.ts`), as a tile scales its picture.
  let laidOut = { width: 480, height: 274 };
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(() => laidOut.width);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(() => laidOut.height);
  const resized: (() => void)[] = [];
  const watch = vi.spyOn(window, "ResizeObserver").mockImplementation(
    class {
      constructor(heard: ResizeObserverCallback) {
        resized.push(() => heard([], this));
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  await open([box()], "preview");
  watch.mockRestore();
  expect(place().getAppState()).toMatchObject(laidOut);
  expect(at(350, 150)).toEqual([240, 137]);

  laidOut = { width: 960, height: 548 };
  await act(async () => {
    for (const heard of resized) heard();
  });
  await settle();
  expect(place().getAppState()).toMatchObject(laidOut);
  expect(at(350, 150)).toEqual([480, 274]);
});
