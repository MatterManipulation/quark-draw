// @vitest-environment jsdom
// Live items in the window, on the kit's test port, with Matter's page
// standing in for gluons (`testGluons`: a box that names its item, a
// search that finds what the test gives it). jsdom draws no canvas, so the
// editor is stood in for at its edge: it holds the things, draws the host's
// toolbar end and each live item through `renderEmbeddable` as the editor
// does, and says a change made with `captureUpdate: IMMEDIATELY` is durable.
// What the stand-in leaves unproven: where the editor places a tile, that it
// mounts one only in view, its press, double press, Enter and Escape, its
// keys, wheel and clipboard, rotation, and pictures (see the report).
import type { GluonRef } from "@matter/sdk";
import { testClient, testGluons, testWindowPort } from "@matter/testing";
import { act, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { BoardScene, Boards, Page } from "../src/service.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Thing {
  id: string;
  type: string;
  version: number;
  isDeleted: boolean;
  x: number;
  y: number;
  customData?: Record<string, unknown>;
  [field: string]: unknown;
}
interface AppState {
  zoom: { value: number };
  scrollX: number;
  scrollY: number;
  width: number;
  height: number;
  selectedElementIds: Record<string, true>;
  editingTextElement: null;
  resizingElement: null;
  newElement: null;
  multiElement: null;
  cursorButton: "up";
  activeEmbeddable: { element: Thing | undefined; state: "hover" | "active" } | null;
}
type Increment = { type: "durable"; change: { elements: Record<string, Thing> } };
interface EditorProps {
  initialData: { elements: Thing[] };
  onInitialize(api: unknown): void;
  viewModeEnabled: boolean;
  renderEmbeddable?(element: Thing, appState: AppState): ReactNode;
  renderToolbarEnd?(): ReactNode;
  onDuplicate?(
    next: Thing[],
    prev: Thing[],
    data: { duplicateElements: Map<string, Thing> },
  ): unknown;
}
/** The stand-in's API, and what the test does as the person. */
interface Stand {
  elements: Thing[];
  appState: AppState;
  readonly still: boolean;
  readonly viewports: unknown[];
  /** Each tile fitted to its picture: its id and the picture's height. */
  readonly fits: unknown[];
  readonly node: () => HTMLElement | null;
  readonly props: () => EditorProps;
  /** Times the host drew this editor again. */
  draws: number;
  zoomTo(value: number): void;
}

const editors = vi.hoisted(() => {
  (globalThis as { Path2D?: unknown }).Path2D ??= class {};
  return { open: [] as Stand[] };
});

vi.mock("@excalidraw/excalidraw", async (importOriginal) => {
  const real = await importOriginal<typeof import("@excalidraw/excalidraw")>();
  const none = () => null;
  const MainMenu = Object.assign(none, {
    DefaultItems: { SaveAsImage: none, SearchMenu: none, Help: none, ClearCanvas: none },
  });
  return { ...real, Excalidraw: StandInEditor, MainMenu };
});

function StandInEditor(props: EditorProps) {
  const [, redraw] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const [api] = useState(() => {
    const increments = new Set<(increment: Increment) => void>();
    const changes = new Set<(elements: Thing[], appState: AppState) => void>();
    let latest = props;
    const changed = () => {
      for (const listener of changes) listener(stand.elements, stand.appState);
      redraw((n) => n + 1);
    };
    const stand: Stand & Record<string, unknown> = {
      elements: [...props.initialData.elements],
      appState: {
        zoom: { value: 1 },
        scrollX: 0,
        scrollY: 0,
        width: 1000,
        height: 800,
        selectedElementIds: {},
        editingTextElement: null,
        resizingElement: null,
        newElement: null,
        multiElement: null,
        cursorButton: "up",
        activeEmbeddable: null,
      },
      still: props.viewModeEnabled,
      viewports: [],
      fits: [],
      draws: 0,
      fitLiveItem: (id: string, tall: number) => stand.fits.push([id, tall]),
      node: () => root.current,
      props: () => latest,
      set latestProps(next: EditorProps) {
        if (next !== latest) stand.draws++;
        latest = next;
      },
      isDestroyed: false,
      getSceneElementsIncludingDeleted: () => stand.elements,
      getSceneElements: () => stand.elements.filter((each) => !each.isDeleted),
      getAppState: () => stand.appState,
      updateScene: ({ elements, captureUpdate }: { elements: Thing[]; captureUpdate: string }) => {
        const before = new Set(stand.elements);
        stand.elements = [...elements];
        // As the editor's store: a captured change is durable, with what it touched.
        if (captureUpdate === "IMMEDIATELY") {
          const touched = elements.filter((each) => !before.has(each));
          const increment: Increment = {
            type: "durable",
            change: { elements: Object.fromEntries(touched.map((each) => [each.id, each])) },
          };
          for (const listener of increments) listener(increment);
        }
        changed();
      },
      setViewport: (options: unknown) => stand.viewports.push(options),
      selection: {
        select: (id: string) => {
          stand.appState = { ...stand.appState, selectedElementIds: { [id]: true } };
          changed();
        },
      },
      onIncrement: (listener: (increment: Increment) => void) => {
        increments.add(listener);
        return () => increments.delete(listener);
      },
      onChange: (listener: (elements: Thing[], appState: AppState) => void) => {
        changes.add(listener);
        return () => changes.delete(listener);
      },
      zoomTo: (value) => {
        stand.appState = { ...stand.appState, zoom: { value } };
        changed();
      },
    };
    return stand;
  });
  (api as unknown as { latestProps: EditorProps }).latestProps = props;
  useEffect(() => {
    editors.open.push(api);
    props.onInitialize(api);
    return () => {
      editors.open.splice(editors.open.indexOf(api), 1);
    };
  }, [api, props.onInitialize]);
  return (
    <div ref={root} className="stand-in">
      {!props.viewModeEnabled && <div role="toolbar">{props.renderToolbarEnd?.()}</div>}
      {api.elements
        .filter((each) => !each.isDeleted && each.type === "embeddable")
        .map((each) => (
          <section key={each.id} aria-label={`Tile ${each.id}`}>
            {props.renderEmbeddable?.(each, api.appState)}
          </section>
        ))}
    </div>
  );
}

/** Times an owner's view was drawn, over all tests. */
let ownerDraws = 0;

/** Matter's page, drawing a gluon as a line naming it, finding `found`. */
const gluons = (found: () => GluonRef[]) =>
  testGluons({
    // As Matter's slot draws it: its owner's view, or Matter's own line while
    // it waits for the owner.
    Box: ({ gluon }) => {
      ownerDraws++;
      return (
        <div className="quark-slot-view" role={gluon.id === "waits" ? "status" : undefined}>
          <output>{`${gluon.kind}:${gluon.id}`}</output>
        </div>
      );
    },
    describe: (gluon) => ({ state: "live", title: gluon.title, needsYou: false }),
    find: found,
  });

const terminal = { id: "terminal", installation: "terminal-1", title: "Terminal" };
const ref = (id: string, quark = terminal, kind = "session"): GluonRef => ({
  quark,
  kind,
  id,
  title: `Shell ${id}`,
});

let ui: typeof import("../ui/index.js").default;
let outbox: typeof import("../ui/outbox.js").outbox;
let addLiveItem: typeof import("../ui/LiveItems.js").addLiveItem;
beforeAll(async () => {
  ui = (await import("../ui/index.js")).default;
  outbox = (await import("../ui/outbox.js")).outbox;
  addLiveItem = (await import("../ui/LiveItems.js")).addLiveItem;
});

const shape = (id: string): Thing => ({
  id,
  type: "rectangle",
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  x: 0,
  y: 0,
  width: 40,
  height: 20,
  index: "a0",
});
const tile = (id: string, gluon: GluonRef, extra: Partial<Thing> = {}): Thing => ({
  ...shape(id),
  type: "embeddable",
  width: 480,
  height: 300,
  link: null,
  customData: { liveItem: gluon },
  ...extra,
});
/** A board holding `things` in the order given, each with its place in the
 * board's order as the editor writes it. */
const scene = (...things: Thing[]) => ({
  things: Object.fromEntries(
    things.map((each, at) => [each.id, JSON.stringify({ ...each, index: `a${at}` })]),
  ),
  selected: [],
  shown: { things: [], asks: 0 },
});
const plans = { id: "plans", title: "Launch plans", at: "2026-11-13T09:00:00.000Z", things: 1 };

const drawn: { root: Root; node: HTMLElement }[] = [];
afterEach(async () => {
  for (const each of drawn.splice(0)) {
    await act(async () => each.root.unmount());
    each.node.remove();
  }
  outbox.reset();
});

/** Board `board` held in `place`, with the quark's Controller beside it, as
 * Matter draws them; Matter's page finds `found`. */
async function hold(
  run: ReturnType<typeof testWindowPort>,
  board: string,
  place: "pane" | "preview",
  found: () => GluonRef[] = () => [],
) {
  const Held = ui.gluons?.["held-board"];
  const Controller = ui.Controller;
  if (!Held || !Controller) throw new Error("Draw holds boards and sends what changed");
  // Nothing asked of the page, as Matter gives the Controller from the start.
  run.set(Page.asks, { measures: [], pictures: [] });
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  drawn.push({ root, node });
  await act(async () =>
    root.render(
      run.window(
        gluons(found).wrap(
          <Suspense>
            <Controller client={testClient()} />
            <Held id={board} place={place} framed={false} open={() => {}} client={testClient()} />
          </Suspense>,
        ),
      ).element,
    ),
  );
  const stand = editors.open.find(
    (each) => node.contains(each.node()) && !each.node()?.closest(".draw-live"),
  );
  if (!stand) throw new Error("the board's editor is drawn");
  return { node, stand };
}

const press = async (element: Element | null | undefined) => {
  expect(element).toBeTruthy();
  await act(async () => (element as HTMLElement).click());
};
const named = (within: HTMLElement, name: string) =>
  [...within.querySelectorAll<HTMLElement>("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === name,
  );
/** The picker's option for the item titled `title`. */
const option = (within: HTMLElement, title: string) =>
  [...within.querySelectorAll<HTMLElement>("[role=option]")].find(
    (each) => each.querySelector(".matter-gluon-title")?.textContent === title,
  );
/** Opens Add from a quark, then Matter's picker in its list, and lets the search answer.
 * The list's own button has the toolbar's name, so it is found inside the list. */
const openPicker = async (node: HTMLElement) => {
  await press(named(node, "Add from a quark"));
  const list = node.querySelector<HTMLElement>('[role="dialog"][aria-label="Live items"]');
  await press(list ? named(list, "Add from a quark") : undefined);
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });
};
const committed = (run: ReturnType<typeof testWindowPort>) =>
  run.calls
    .filter((call) => call.member === "commit")
    .flatMap((call) =>
      (call.input as { things: string[] }).things.map((each) => JSON.parse(each) as Thing),
    );

test("Add from a quark puts the item in the middle of the view, keeping Matter's reference as it came", async () => {
  const run = testWindowPort();
  run.on(BoardScene.commit, () => ({ lost: [] }));
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(shape("note")), { board: "plans" });
  const shell = ref("a");
  const { node, stand } = await hold(run, "plans", "pane", () => [shell]);

  await openPicker(node);
  expect(node.querySelector('[role="dialog"][aria-label="Live items"]')).toBeTruthy();
  await press(option(node, "Shell a"));

  const added = stand.elements.find((each) => each.type === "embeddable");
  expect(added?.customData).toEqual({ liveItem: shell });
  // The middle of a 1000 × 800 view at 100%, for a new tile: its picture's
  // width, and a height it has until its owner draws it.
  expect([added?.x, added?.y, added?.width, added?.height]).toEqual([260, 250, 480, 300]);
  expect(added?.link).toBeNull();
  expect(stand.appState.selectedElementIds).toEqual({ [added?.id as string]: true });
  // What the board keeps is the reference, exactly.
  expect(committed(run).find((each) => each.id === added?.id)?.customData).toEqual({
    liveItem: shell,
  });
  // Its owner draws it, under its name as Matter stamped it.
  const drawnTile = node.querySelector(`[aria-label="Tile ${added?.id}"]`);
  expect(drawnTile?.querySelector(".draw-live-name")?.textContent).toBe("Shell a");
  expect(drawnTile?.querySelector("output")?.textContent).toBe("session:a");
});

test("far out, a tile shows its name instead of its owner's view", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(tile("t", ref("a"))), { board: "plans" });
  const { node, stand } = await hold(run, "plans", "pane");
  expect(node.querySelector("output")?.textContent).toBe("session:a");
  await act(async () => stand.zoomTo(0.29));
  expect(node.querySelector("output")).toBeNull();
  expect(node.querySelector(".draw-live-card")?.textContent).toBe("Shell a");
  await act(async () => stand.zoomTo(0.3));
  expect(node.querySelector("output")?.textContent).toBe("session:a");
});

test("a tile is a picture of its item at the tile's width, with a head that stays readable", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(tile("t", ref("a"), { width: 960, height: 600 })), {
    board: "plans",
  });
  const { node, stand } = await hold(run, "plans", "pane");
  const picture = () => node.querySelector<HTMLElement>(".draw-live-preview")?.style;
  const head = () => node.querySelector<HTMLElement>(".draw-live-head-room")?.style.height;
  // Twice the picture's width: everything twice as large.
  expect(picture()?.width).toBe("480px");
  expect(picture()?.transform).toContain("scale(2)");
  expect(head()).toBe("52px");
  // Small on screen, the head stops shrinking at 22 pixels.
  await act(async () => stand.zoomTo(0.25));
  expect(picture()?.transform).toContain("scale(0.5)");
  expect(head()).toBe("22px");
});

test("zooming and pointing at tiles draws nothing in them again, and a board's picture stays sharp", async () => {
  const run = testWindowPort();
  const sketch = { ...plans, id: "sketch", title: "Kitchen sketch" };
  run.set(Boards.state, { boards: [plans, sketch] });
  const draw = { id: "draw", installation: "draw-1", title: "Draw" };
  const board = tile("b", ref("sketch", draw, "held-board"));
  const small = { ...board, id: "s", width: 336, height: 210 };
  run.set(BoardScene.scene, scene(tile("t", ref("a")), board, small), { board: "plans" });
  run.set(BoardScene.scene, scene(shape("note")), { board: "sketch" });
  const { node, stand } = await hold(run, "plans", "pane");
  const picture = () =>
    node.querySelector<HTMLElement>('[aria-label="Tile b"] .draw-live-preview')?.style;
  const laidOut = () => [picture()?.width, picture()?.height];
  const held = editors.open.find((each) =>
    node.querySelector('[aria-label="Tile b"]')?.contains(each.node()),
  );
  const before = [ownerDraws, held?.draws];

  // Under the head's 26, the rest of a tile of 480 by 300.
  expect(laidOut()).toEqual(["480px", "274px"]);
  // Opened smaller, it is drawn no larger than it is shown.
  expect(
    node.querySelector<HTMLElement>('[aria-label="Tile s"] .draw-live-preview')?.style.width,
  ).toBe("336px");
  for (const zoom of [0.95, 0.8, 0.55]) await act(async () => stand.zoomTo(zoom));
  stand.appState = {
    ...stand.appState,
    activeEmbeddable: { element: stand.elements[0], state: "hover" },
  };
  await act(async () => stand.zoomTo(0.9));
  expect(laidOut()).toEqual(["480px", "274px"]);
  expect(picture()?.transform).toContain("scale(0.9)");
  expect([ownerDraws, held?.draws]).toEqual(before);

  // Laid out anew once its tile is a quarter larger, not again on the way back.
  await act(async () => stand.zoomTo(1.5));
  expect(laidOut()).toEqual(["720px", "411px"]);
  for (const zoom of [1.2, 1.5, 1.2]) await act(async () => stand.zoomTo(zoom));
  expect(laidOut()).toEqual(["720px", "411px"]);
  expect(picture()?.transform).toContain("scale(0.8)");
  // Under half, it is laid out anew too; its head stops shrinking at 22 pixels.
  await act(async () => stand.zoomTo(0.4));
  expect(laidOut()).toEqual(["192px", "98px"]);
  // On a dense screen its canvas stays under 3,840 of the screen's pixels.
  vi.stubGlobal("devicePixelRatio", 3);
  await act(async () => stand.zoomTo(4));
  vi.unstubAllGlobals();
  expect(laidOut()[0]).toBe("1280px");
});

test("a tile takes its picture's height once its owner has drawn it, not while Matter waits", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(tile("t", ref("a")), tile("w", ref("waits"))), {
    board: "plans",
  });
  const tall = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 258,
  });
  try {
    const { stand } = await hold(run, "plans", "pane");
    // The head's 26 over a preview of 258, in the picture's pixels.
    expect(stand.fits).toEqual([["t", 284]]);
  } finally {
    if (tall) Object.defineProperty(HTMLElement.prototype, "offsetHeight", tall);
  }
});

test("a board holds 24 live items: the 25th is refused in one line", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  const held = Array.from({ length: 24 }, (_, n) => tile(`t${n}`, ref(`i${n}`)));
  run.set(BoardScene.scene, scene(...held), { board: "plans" });
  const { node, stand } = await hold(run, "plans", "pane", () => [ref("more")]);
  await openPicker(node);
  await press(option(node, "Shell more"));
  expect(
    stand.elements.filter((each) => each.type === "embeddable" && !each.isDeleted),
  ).toHaveLength(24);
  expect(node.querySelector('[role="status"]')?.textContent).toBe(
    "A board holds at most 24 live items.",
  );
});

test("taking a tile off the board leaves the item to its owner, and adding it again brings back that tile", async () => {
  // A commit answers as the backend does: nothing it held was newer.
  const run = testWindowPort();
  run.on(BoardScene.commit, () => ({ lost: [] }));
  run.set(Boards.state, { boards: [plans] });
  const shell = ref("a");
  run.set(BoardScene.scene, scene(tile("t", shell, { x: 5000, y: 5000 })), { board: "plans" });
  const { node, stand } = await hold(run, "plans", "pane", () => [shell]);
  await openPicker(node);
  // Held already, its pick takes it off.
  await press(option(node, "Shell a"));
  expect(stand.elements.find((each) => each.id === "t")?.isDeleted).toBe(true);
  // Nothing was asked of its owner: only the board's own calls.
  expect(run.calls.map((call) => call.member).filter((member) => member !== "select")).toEqual([
    "commit",
  ]);
  await press(option(node, "Shell a"));
  const back = stand.elements.filter((each) => each.type === "embeddable");
  expect(back.map((each) => [each.id, each.isDeleted, each.x])).toEqual([["t", false, 260]]);
});

test("adding an item already on the board brings the person to it", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(tile("t", ref("a")), shape("note")), { board: "plans" });
  const { stand } = await hold(run, "plans", "pane");
  const before = stand.elements.length;
  await act(async () => {
    expect(addLiveItem(stand as never, ref("a"))).toBe("there");
  });
  expect(stand.elements).toHaveLength(before);
  expect(stand.viewports).toEqual([
    { target: expect.objectContaining({ id: "t" }), fit: "none", animation: true },
  ]);
  expect(stand.appState.selectedElementIds).toEqual({ t: true });
});

test("a copy of a live item isn't made by duplicating or pasting", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(tile("t", ref("a")), shape("note")), { board: "plans" });
  const { stand } = await hold(run, "plans", "pane");
  const copies = [tile("t-copy", ref("a")), shape("note-copy")];
  const kept = stand.props().onDuplicate?.([...stand.elements, ...copies], stand.elements, {
    duplicateElements: new Map(copies.map((each) => [each.id, each])),
  }) as Thing[];
  expect(kept.map((each) => each.id)).toEqual(["t", "note", "note-copy"]);
});

test("a board to look at draws its live items as their names, and a board on a board as a still picture", async () => {
  const run = testWindowPort();
  const sketch = { ...plans, id: "sketch", title: "Kitchen sketch" };
  run.set(Boards.state, { boards: [plans, sketch] });
  const draw = { id: "draw", installation: "draw-1", title: "Draw" };
  run.set(
    BoardScene.scene,
    scene(tile("t", ref("a")), tile("b", ref("sketch", draw, "held-board"))),
    { board: "plans" },
  );
  run.set(BoardScene.scene, scene(tile("inner", ref("plans", draw, "held-board"))), {
    board: "sketch",
  });

  // In a preview, no owner's view at all.
  const preview = await hold(run, "plans", "preview");
  expect(preview.node.querySelector("output")).toBeNull();
  expect(
    [...preview.node.querySelectorAll(".draw-live-card")].map((each) => each.textContent),
  ).toEqual(["Shell a", "Shell sketch"]);

  // In a pane, the terminal is live; the board on it is the editor, still,
  // whose own board on it is its name: the circle ends there.
  const pane = await hold(run, "plans", "pane");
  expect(pane.node.querySelector('[aria-label="Tile t"] output')?.textContent).toBe("session:a");
  const picture = editors.open.find((each) =>
    pane.node.querySelector('[aria-label="Tile b"]')?.contains(each.node()),
  );
  expect(picture?.still).toBe(true);
  expect(pane.node.querySelector('[aria-label="Tile b"] .draw-live-card')?.textContent).toBe(
    "Shell plans",
  );
});
