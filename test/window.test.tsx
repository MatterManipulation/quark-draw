// @vitest-environment jsdom
// The window as a person meets it, on the kit's test port, with the quark's
// Controller drawn apart from it as Matter mounts it. jsdom draws no canvas,
// so the editor component is stood in for at its edge: a list of the
// things it holds, which the test changes as a person's finished stroke
// would, through the same API the editor gives (`onIncrement` with the things
// a change touched, `onChange`, `updateScene`). It opens its data as the
// editor does, through the editor's `restoreElements`; the editor's own merge
// (`reconcileElements`, `restoreElements`) is the real one.
import { testClient, testFailure, testFrame, testWindowPort } from "@matter/testing";
import { act, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { BoardScene, Boards, Page } from "../src/service.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Thing {
  id: string;
  version: number;
  isDeleted: boolean;
  [field: string]: unknown;
}
type Listener<A extends unknown[]> = (...args: A) => void;

/** The stand-in editor's API, and what the test does as the person. */
interface Stand {
  elements: Thing[];
  readonly still: boolean;
  /** Where it is drawn. */
  readonly node: () => HTMLElement | null;
  /** Each place the board was asked to go to. */
  readonly shows: { target: Thing[] }[];
  /** A finished change: these things replace theirs, and the editor says it is durable. */
  finish(changed: Thing[]): void;
  /** A change under way, the pointer held down until the next finished
   * change: the editor says it is ephemeral. */
  drag(changed: Thing[]): void;
  /** A press in the editor that selects `ids`: a durable change of the selection alone. */
  choose(ids: string[]): void;
  /** A press in the editor that changes nothing it keeps; the editor still redraws. */
  touch(): void;
  /** The person opens `id`'s text to type in it, or closes it, having typed
   * `typed` (a finished change, said before the editor redraws, as the editor
   * does). The editor redraws either way. */
  edit(id: string | null, typed?: Thing[]): void;
}
type Increment = { type: "durable" | "ephemeral"; change: { elements: Record<string, Thing> } };

const editors = vi.hoisted(() => {
  // The editor polyfills canvas paths as it loads; jsdom has none.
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

function StandInEditor(props: {
  initialData: { elements: Thing[] };
  onInitialize(api: unknown): void;
  viewModeEnabled: boolean;
  children?: ReactNode;
}) {
  const [, redraw] = useState(0);
  const root = useRef<HTMLUListElement>(null);
  const [api] = useState(() => {
    const increments = new Set<Listener<[Increment]>>();
    let appState = {
      selectedElementIds: {} as Record<string, true>,
      editingTextElement: null as { id: string } | null,
      resizingElement: null,
      newElement: null,
      multiElement: null,
      cursorButton: "up",
    };
    const changes = new Set<Listener<[Thing[], typeof appState]>>();
    const replace = (changed: Thing[]) => {
      const byId = new Map(stand.elements.map((e) => [e.id, e]));
      for (const each of changed) byId.set(each.id, each);
      stand.elements = [...byId.values()];
    };
    const emit = (type: Increment["type"], changed: Thing[]) => {
      const elements = Object.fromEntries(changed.map((each) => [each.id, each]));
      for (const listener of increments) listener({ type, change: { elements } });
    };
    const press = () =>
      root.current?.dispatchEvent(new Event("pointerdown", { bubbles: true, cancelable: true }));
    const stand: Stand & Record<string, unknown> = {
      // The editor opens its data as `initializeScene` does.
      elements: restoreElements(props.initialData.elements as never, null, {
        repairBindings: true,
        deleteInvisibleElements: true,
      }) as unknown as Thing[],
      still: props.viewModeEnabled,
      node: () => root.current,
      isDestroyed: false,
      // A board to look at is fitted to its picture.
      shows: [],
      setViewport: (to: { target: Thing[] }) => stand.shows.push(to),
      getSceneElements: () => stand.elements.filter((each) => !each.isDeleted),
      getSceneElementsIncludingDeleted: () => stand.elements,
      getAppState: () => appState,
      updateScene: ({ elements }: { elements: Thing[] }) => {
        stand.elements = [...elements];
        redraw((n) => n + 1);
      },
      onIncrement: (listener: Listener<[Increment]>) => {
        increments.add(listener);
        return () => increments.delete(listener);
      },
      onChange: (listener: Listener<[Thing[], typeof appState]>) => {
        changes.add(listener);
        return () => changes.delete(listener);
      },
      // The editor says each change it draws, finished or not.
      finish: (changed) => {
        appState = { ...appState, cursorButton: "up" };
        replace(changed);
        emit("durable", changed);
        for (const listener of changes) listener(stand.elements, appState);
        redraw((n) => n + 1);
      },
      drag: (changed) => {
        appState = { ...appState, cursorButton: "down" };
        replace(changed);
        emit("ephemeral", changed);
        for (const listener of changes) listener(stand.elements, appState);
      },
      choose: (ids) => {
        press();
        appState = {
          ...appState,
          selectedElementIds: Object.fromEntries(ids.map((id) => [id, true])),
        };
        for (const listener of changes) listener(stand.elements, appState);
        emit("durable", []);
      },
      touch: () => {
        press();
        for (const listener of changes) listener(stand.elements, appState);
      },
      edit: (id, typed = []) => {
        appState = { ...appState, editingTextElement: id === null ? null : { id } };
        if (typed.length > 0) {
          replace(typed);
          emit("durable", typed);
        }
        for (const listener of changes) listener(stand.elements, appState);
        redraw((n) => n + 1);
      },
    };
    return stand;
  });
  useEffect(() => {
    editors.open.push(api);
    props.onInitialize(api);
    return () => {
      (api as unknown as { isDestroyed: boolean }).isDestroyed = true;
      editors.open.splice(editors.open.indexOf(api), 1);
    };
  }, [api, props.onInitialize]);
  return (
    <ul ref={root} aria-label="On the board">
      {api.elements
        .filter((e) => !e.isDeleted)
        .map((e) => (
          <li key={e.id}>{e.id}</li>
        ))}
    </ul>
  );
}

let ui: typeof import("../ui/index.js").default;
let outbox: typeof import("../ui/outbox.js").outbox;
let restoreElements: typeof import("@excalidraw/excalidraw").restoreElements;
beforeAll(async () => {
  ui = (await import("../ui/index.js")).default;
  outbox = (await import("../ui/outbox.js")).outbox;
  restoreElements = (await import("@excalidraw/excalidraw")).restoreElements;
});

/** One editor's thing, complete as the editor makes it; its nonce is its
 * version unless `extra` says otherwise. */
const thing = (id: string, version: number, index: string, extra: Partial<Thing> = {}): Thing => {
  const [made] = restoreElements(
    [
      {
        type: "rectangle",
        id,
        version,
        versionNonce: version,
        index,
        x: 0,
        y: 0,
        width: 40,
        height: 20,
        ...extra,
      } as never,
    ],
    null,
  );
  return made as unknown as Thing;
};
const text = (each: Thing) => JSON.stringify(each);
const scene = (...things: Thing[]) => ({
  things: Object.fromEntries(things.map((each) => [each.id, text(each)])),
  selected: [],
  shown: { things: [] as string[], asks: 0 },
});
/** What each commit carried: its board and each thing as id@version, with
 * its nonce where it isn't its version. */
const commits = (calls: readonly { member: string; input: unknown }[]) =>
  calls
    .filter((call) => call.member === "commit")
    .map((call) => {
      const { board, things } = call.input as { board: string; things: string[] };
      return {
        board,
        things: things.map((each) => {
          const parsed = JSON.parse(each) as Thing;
          const nonce = parsed.versionNonce === parsed.version ? "" : `/${parsed.versionNonce}`;
          return `${parsed.id}@${parsed.version}${nonce}`;
        }),
      };
    });

const board = (id: string, title: string, at: string, things = 0) => ({ id, title, at, things });
const plans = board("plans", "Launch plans", "2026-11-13T09:00:00.000Z", 1);
const sketch = board("sketch", "Kitchen sketch", "2026-11-12T09:00:00.000Z", 1);

let root: Root | undefined;
let container: HTMLDivElement;
/** What else a test drew beside the window: the Controller, a held board. */
const others: { root: Root; node: HTMLDivElement }[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  if (root) await act(async () => root?.unmount());
  root = undefined;
  container?.remove();
  for (const each of others.splice(0)) {
    await act(async () => each.root.unmount());
    each.node.remove();
  }
  outbox.reset();
});

/** Draws `element` on the port in a root of its own, apart from the window. */
async function apart(run: ReturnType<typeof testWindowPort>, element: ReactNode) {
  const node = document.createElement("div");
  document.body.append(node);
  const drawn = { root: createRoot(node), node };
  others.push(drawn);
  await act(async () => drawn.root.render(run.window(<Suspense>{element}</Suspense>).element));
  return drawn;
}

/** The quark's Controller, mounted as Matter mounts it while the quark runs. */
async function control(run: ReturnType<typeof testWindowPort>) {
  // Nothing asked of the page, as Matter gives the Controller from the start.
  run.set(Page.asks, { measures: [], pictures: [] });
  const Controller = ui.Controller;
  if (Controller) await apart(run, <Controller client={testClient()} />);
}

/** Board `id` held elsewhere, in a pane or a preview. */
async function hold(run: ReturnType<typeof testWindowPort>, id: string, place: "pane" | "preview") {
  const Held = ui.gluons?.["held-board"];
  if (!Held) throw new Error("Draw offers held boards");
  return apart(
    run,
    <Held id={id} place={place} framed={false} open={() => {}} client={testClient()} />,
  );
}

/** The window at `start`, its place held as Matter holds it: each move
 * and each name it gives itself are kept. */
async function draw(
  run: ReturnType<typeof testWindowPort>,
  start: { id?: string },
  frame?: ReturnType<typeof testFrame>,
) {
  await control(run);
  const Drawn = ui.View;
  if (!Drawn) throw new Error("Draw draws a window");
  const View = Drawn;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const view = (
    <Suspense>
      <View client={testClient()} />
    </Suspense>
  );
  const win = run.window(frame ? frame.wrap(view) : view, {
    at: { view: "board", params: start },
  });
  await act(async () => root?.render(win.element));
  return {
    places: () => win.navigationRequests.map((each) => each.params),
    names: win.titleChanges,
  };
}

const button = (name: string) => {
  const found = [...container.querySelectorAll<HTMLButtonElement>("button")].filter(
    (each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === name,
  );
  expect(found, `one button named ${name}`).toHaveLength(1);
  return found[0] as HTMLButtonElement;
};
/** A rename or a delete answers the line saying what it did. */
const answerBoardOps = (run: ReturnType<typeof testWindowPort>) => {
  run.on(Boards.rename, () => "Done.");
  run.on(Boards.remove, () => "Done.");
};
/** An entry of Matter's action menu, which is drawn over the window, not in it. */
const entry = (name: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].filter(
    (each) => each.textContent?.trim() === name,
  );
  expect(found, `one menu entry named ${name}`).toHaveLength(1);
  return found[0] as HTMLElement;
};
const rowOf = (title: string) =>
  [...container.querySelectorAll<HTMLButtonElement>(".draw-board-open")].find((row) =>
    row.textContent?.includes(title),
  );
const onBoard = () =>
  [...container.querySelectorAll('[aria-label="On the board"] li')].map((li) => li.textContent);
/** The editor drawn in `within`: the window's unless said. */
const editor = (within: HTMLElement = container) => {
  const open = editors.open.filter((each) => within.contains(each.node()));
  expect(open).toHaveLength(1);
  return open[0] as Stand;
};
/** What `stand` shows of thing `id`: its version and nonce. */
const shown = (stand: Stand, id: string) => {
  const found = stand.elements.find((each) => each.id === id);
  return found && `${found.version}/${found.versionNonce}`;
};
/** A port that answers each commit with `lost`, and records each it answered. */
const answering = (lost: (things: string[]) => string[] = () => []) => {
  const answered: string[][] = [];
  const run = testWindowPort();
  run.on(BoardScene.commit, ({ things }) => {
    const ids = things.map((each) => (JSON.parse(each) as Thing).id);
    answered.push(ids);
    return { lost: lost(ids) };
  });
  return { run, answered };
};

test("no boards: one line and the call to make one, which opens the board made", async () => {
  const made = board("fresh", "Untitled", "2026-11-13T10:00:00.000Z");
  const run = testWindowPort();
  run.on(Boards.create, () => made);
  run.set(Boards.state, { boards: [] });
  const { places } = await draw(run, {});
  expect(container.textContent).toContain("No boards yet");
  await act(async () => {
    run.set(Boards.state, { boards: [made] });
    button("New board").click();
  });
  expect(run.calls).toEqual([{ service: "boards", member: "create", input: {} }]);
  expect(places().at(-1)).toEqual({ id: "fresh" });
  expect(rowOf("Untitled")?.getAttribute("aria-current")).toBe("page");
});

test("the boards newest first, each with when it changed, the newest open when none is named", async () => {
  vi.useFakeTimers({ now: new Date("2026-11-13T09:12:00.000Z"), toFake: ["Date"] });
  try {
    const run = testWindowPort();
    run.set(Boards.state, { boards: [plans, sketch] });
    run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
    const { places, names } = await draw(run, {});
    const rows = [...container.querySelectorAll(".draw-board-open")].map((row) => [
      row.querySelector(".draw-board-title")?.textContent,
      row.querySelector("time")?.textContent,
    ]);
    expect(rows).toEqual([
      ["Launch plans", "12 min ago"],
      ["Kitchen sketch", "yesterday"],
    ]);
    expect(places()).toEqual([{ id: "plans" }]);
    expect(names.at(-1)).toBe("Launch plans");
    expect(rowOf("Launch plans")?.getAttribute("aria-current")).toBe("page");
    expect(onBoard()).toEqual(["note"]);
  } finally {
    vi.useRealTimers();
  }
});

test("picking a board opens it in the editor", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  run.set(BoardScene.scene, scene(thing("stove", 2, "a0"), thing("sink", 1, "a1")), {
    board: "sketch",
  });
  await draw(run, { id: "plans" });
  await act(async () => rowOf("Kitchen sketch")?.click());
  expect(rowOf("Kitchen sketch")?.getAttribute("aria-current")).toBe("page");
  expect(rowOf("Launch plans")?.getAttribute("aria-current")).toBeNull();
  expect(onBoard()).toEqual(["stove", "sink"]);
});

test("an agent's ask to show things moves the board there, each time it is asked", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  const held = scene(thing("note", 1, "a0"), thing("stove", 1, "a1"));
  // Asked before the window opened: it moves nothing.
  run.set(BoardScene.scene, { ...held, shown: { things: ["note"], asks: 3 } }, { board: "plans" });
  await draw(run, { id: "plans" });
  const went = () => editors.open[0]?.shows.map(({ target }) => target.map(({ id }) => id));
  expect(went()).toEqual([]);
  await act(async () =>
    run.set(
      BoardScene.scene,
      { ...held, shown: { things: ["stove"], asks: 4 } },
      { board: "plans" },
    ),
  );
  expect(went()).toEqual([["stove"]]);
  // The same things asked again, and then the whole board.
  await act(async () =>
    run.set(
      BoardScene.scene,
      { ...held, shown: { things: ["stove"], asks: 5 } },
      { board: "plans" },
    ),
  );
  await act(async () =>
    run.set(BoardScene.scene, { ...held, shown: { things: [], asks: 6 } }, { board: "plans" }),
  );
  expect(went()).toEqual([["stove"], ["stove"], ["note", "stove"]]);
});

test("a board picked before its content arrives shows nothing of the board before it", async () => {
  const run = testWindowPort();
  run.on(BoardScene.commit, () => ({ lost: [] }));
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await draw(run, { id: "plans" });
  await act(async () => rowOf("Kitchen sketch")?.click());
  expect(onBoard()).toEqual([]);
  expect(container.textContent).toContain("Opening the board");
  await act(async () =>
    run.set(BoardScene.scene, scene(thing("stove", 1, "a0")), { board: "sketch" }),
  );
  expect(onBoard()).toEqual(["stove"]);
  await act(async () => editor().finish([thing("sink", 1, "a1")]));
  expect(commits(run.calls)).toEqual([{ board: "sketch", things: ["sink@1"] }]);
});

test("a finished change commits what it touched, and nothing under way", async () => {
  const run = testWindowPort();
  run.on(BoardScene.commit, () => ({ lost: [] }));
  run.set(Boards.state, { boards: [plans] });
  const note = thing("note", 1, "a0");
  const box = thing("box", 3, "a1");
  run.set(BoardScene.scene, scene(note, box), { board: "plans" });
  await draw(run, { id: "plans" });
  await act(async () => editor().drag([thing("box", 4, "a1")]));
  expect(commits(run.calls)).toEqual([]);
  await act(async () => editor().finish([thing("box", 5, "a1"), thing("arrow", 1, "a2")]));
  expect(commits(run.calls)).toEqual([{ board: "plans", things: ["box@5", "arrow@1"] }]);
  // Sent and kept: the next change sends only what moved since.
  await act(async () => editor().finish([thing("note", 2, "a0")]));
  expect(commits(run.calls).at(-1)).toEqual({ board: "plans", things: ["note@2"] });
});

test("a change made while a commit is out goes after it, with only what moved", async () => {
  const run = testWindowPort();
  run.on(BoardScene.commit, () => ({ lost: [] }));
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await draw(run, { id: "plans" });
  const release = run.hold(BoardScene.commit);
  await act(async () => editor().finish([thing("note", 2, "a0")]));
  await act(async () => editor().finish([thing("box", 1, "a1")]));
  expect(commits(run.calls)).toEqual([{ board: "plans", things: ["note@2"] }]);
  await act(async () => release());
  expect(commits(run.calls)).toEqual([
    { board: "plans", things: ["note@2"] },
    { board: "plans", things: ["box@1"] },
  ]);
});

test("a commit the disk fails says so once, keeps the work, and goes again with the next change or when asked", async () => {
  let failing = true;
  const run = testWindowPort();
  run.on(BoardScene.commit, () => {
    if (failing) throw testFailure({ code: "STORE_FAILED", message: "Draw couldn't save this." });
    return { lost: [] };
  });
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await draw(run, { id: "plans" });
  await act(async () => editor().finish([thing("box", 1, "a1")]));
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(container.textContent).toContain("Draw couldn't save this.");
  expect(onBoard()).toEqual(["note", "box"]);
  // Nothing goes again by itself.
  expect(commits(run.calls)).toHaveLength(1);
  failing = false;
  await act(async () => editor().finish([thing("note", 2, "a0")]));
  expect(commits(run.calls).at(-1)).toEqual({ board: "plans", things: ["box@1", "note@2"] });
  expect(container.textContent).not.toContain("Draw couldn't save this.");
  failing = true;
  await act(async () => editor().finish([thing("arrow", 1, "a2")]));
  expect(container.textContent).toContain("Draw couldn't save this.");
  failing = false;
  await act(async () => button("Try saving again").click());
  expect(commits(run.calls).at(-1)).toEqual({ board: "plans", things: ["arrow@1"] });
  failing = true;
  await act(async () => editor().finish([thing("box", 2, "a1")]));
  await act(async () => rowOf("Kitchen sketch")?.click());
  await act(async () => rowOf("Launch plans")?.click());
  expect(onBoard()).toEqual(["note", "box", "arrow"]);
  expect(container.textContent).toContain("Draw couldn't save this.");
});

test("a full board says so and keeps the work shown; a removal that makes room goes first, with the rest", async () => {
  const run = testWindowPort();
  run.on(BoardScene.commit, ({ things }) => {
    // As the store: full, until a removal makes room.
    const room = things.some((each) => (JSON.parse(each) as Thing).isDeleted);
    if (!room) throw testFailure({ code: "BOARD_FULL", message: "This board is full." });
    return { lost: [] };
  });
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await draw(run, { id: "plans" });
  await act(async () => editor().finish([thing("box", 1, "a1")]));
  expect(container.textContent).toContain("This board is full.");
  expect(onBoard()).toEqual(["note", "box"]);
  await act(async () => editor().finish([thing("arrow", 1, "a2")]));
  await act(async () => editor().finish([thing("note", 2, "a0", { isDeleted: true })]));
  expect(onBoard()).toEqual(["box", "arrow"]);
  expect(commits(run.calls)).toEqual([
    { board: "plans", things: ["box@1"] },
    { board: "plans", things: ["box@1", "arrow@1"] },
    { board: "plans", things: ["note@2", "box@1", "arrow@1"] },
  ]);
  expect(container.textContent).not.toContain("This board is full.");
});
test("what others commit is merged in and not sent back; the person's newer one stays", async () => {
  const run = testWindowPort();
  run.on(BoardScene.commit, () => ({ lost: [] }));
  run.set(Boards.state, { boards: [plans] });
  const note = thing("note", 1, "a0");
  run.set(BoardScene.scene, scene(note), { board: "plans" });
  await draw(run, { id: "plans" });
  // The person moves the note on (version 3, not yet answered); an agent's
  // box and an older note arrive.
  const release = run.hold(BoardScene.commit);
  await act(async () => editor().finish([thing("note", 3, "a0")]));
  await act(async () =>
    run.set(BoardScene.scene, scene(thing("note", 2, "a0"), thing("box", 4, "a1")), {
      board: "plans",
    }),
  );
  expect(onBoard()).toEqual(["note", "box"]);
  expect(editor().elements.find((e) => e.id === "note")?.version).toBe(3);
  await act(async () => release());
  await act(async () => editor().finish([thing("arrow", 1, "a2")]));
  expect(commits(run.calls)).toEqual([
    { board: "plans", things: ["note@3"] },
    { board: "plans", things: ["arrow@1"] },
  ]);
});

test("a late answer writes nothing into the board opened since", async () => {
  const run = testWindowPort();
  run.on(BoardScene.commit, () => ({ lost: [] }));
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  run.set(BoardScene.scene, scene(thing("stove", 1, "a0")), { board: "sketch" });
  await draw(run, { id: "plans" });
  const release = run.hold(BoardScene.commit);
  await act(async () => editor().finish([thing("note", 2, "a0")]));
  await act(async () => rowOf("Kitchen sketch")?.click());
  await act(async () => release());
  await act(async () => editor().finish([thing("sink", 1, "a1")]));
  expect(commits(run.calls)).toEqual([
    { board: "plans", things: ["note@2"] },
    { board: "sketch", things: ["sink@1"] },
  ]);
});

const selects = (run: ReturnType<typeof testWindowPort>) =>
  run.callsOf(BoardScene.select).map((call) => call.ids);

test("the person's selection is sent once for each change of it", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0"), thing("box", 1, "a1")), {
    board: "plans",
  });
  await draw(run, { id: "plans" });
  await act(async () => editor().choose(["note", "box"]));
  await act(async () => editor().choose(["box", "note"]));
  await act(async () => editor().choose([]));
  expect(run.callsOf(BoardScene.select)).toEqual([
    { board: "plans", ids: ["box", "note"] },
    { board: "plans", ids: [] },
  ]);
});

test("the board's selection is the one of the place last touched; a place that goes sends none", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0"), thing("box", 1, "a1")), {
    board: "plans",
  });
  await draw(run, { id: "plans" });
  const pane = await hold(run, "plans", "pane");
  await act(async () => editor().choose(["note"]));
  await act(async () => editor(pane.node).choose(["box"]));
  // Back in the window, a press that changes nothing.
  await act(async () => editor().touch());
  await act(async () => editor().touch());
  expect(selects(run)).toEqual([["note"], ["box"], ["note"]]);
  await act(async () => pane.root.unmount());
  expect(selects(run)).toEqual([["note"], ["box"], ["note"]]);
});

test("in the hand the open board deleted gives the list back", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans, sketch] });
  for (const { id } of [plans, sketch])
    run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: id });
  const frame = await drawList(run, { id: "plans" });
  await act(async () => rowOf("Launch plans")?.click());
  expect(frame.actions().dock?.label).not.toBe("New board");
  await act(async () => run.set(Boards.state, { boards: [sketch] }));
  expect(frame.actions().dock?.label).toBe("New board");
});

/** The hand's list: its rows' pictures wait to be near, and here none ever is. */
async function drawList(run: ReturnType<typeof testWindowPort>, start: { id?: string }) {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  const frame = testFrame({ hand: true });
  await draw(run, start, frame);
  return frame;
}

test("in the hand a first board that can't be made says why on the list", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [] });
  run.on(Boards.create, () => {
    throw testFailure({ code: "STORE_FAILED", message: "Draw couldn't save this." });
  });
  await drawList(run, {});
  const add = [...document.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent?.trim()) === "New board",
  );
  await act(async () => add?.click());
  expect(container.querySelector('nav[aria-label="Boards"]')?.textContent).toContain(
    "Draw couldn't save this.",
  );
});

test("in the hand the list opens no editor: a board has one once it is gone to", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans, sketch] });
  for (const { id } of [plans, sketch])
    run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: id });
  const frame = await drawList(run, { id: "plans" });
  expect(editors.open).toHaveLength(0);
  await act(async () => rowOf("Launch plans")?.click());
  expect(onBoard()).toEqual(["note"]);
  // Back on the list its editor stays, as it is the one gone back to.
  await act(async () => void frame.back());
  expect(editors.open).toHaveLength(1);
});

test("in the hand a board with nothing on it isn't read for a picture", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans, board("new", "New", "2026-11-11T09:00:00.000Z")] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  const near: ((seen: { isIntersecting: boolean }[]) => void)[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(seen: (typeof near)[number]) {
        near.push(seen);
      }
      observe() {}
      disconnect() {}
    },
  );
  await draw(run, {}, testFrame({ hand: true }));
  await act(async () => {
    for (const seen of near) seen([{ isIntersecting: true }]);
  });
  const read = run.follows.filter((each) => each.member === "scene").map((each) => each.input);
  expect(read).toEqual([{ board: "plans" }]);
});

test("a board that is gone says so, opens no other, and offers the way back", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  const { places } = await draw(run, { id: "gone" });
  expect(container.textContent).toContain("This board was deleted.");
  expect(editors.open).toHaveLength(0);
  expect(places()).toEqual([]);
  await act(async () => button("Open the newest").click());
  expect(places()).toEqual([{}, { id: "plans" }]);
  expect(onBoard()).toEqual(["note"]);
});

test("a row's menu renames and deletes its board", async () => {
  const run = testWindowPort();
  answerBoardOps(run);
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(), { board: "plans" });
  await draw(run, { id: "plans" });
  await act(async () => button("Options for Kitchen sketch").click());
  await act(async () => entry("Rename board…").click());
  const field = container.querySelector<HTMLInputElement>('input[aria-label="Board name"]');
  if (!field) throw new Error("The name's field shows");
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    set?.call(field, "Kitchen, take two");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
  );
  await act(async () => button("Options for Launch plans").click());
  await act(async () => entry("Delete board…").click());
  expect(run.calls.filter((call) => call.member !== "select")).toEqual([
    { service: "boards", member: "rename", input: { board: "sketch", title: "Kitchen, take two" } },
    { service: "boards", member: "remove", input: { board: "plans" } },
  ]);
});

test("a held board: a pane is the editor, a preview takes no input and sends nothing", async () => {
  const run = testWindowPort();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await control(run);
  const held = await hold(run, "plans", "preview");
  expect(held.node.textContent).toBe("note");
  const preview = editor(held.node);
  expect(preview.still).toBe(true);
  await act(async () => preview.finish([thing("note", 2, "a0")]));
  await act(async () => preview.choose(["note"]));
  expect(run.calls).toEqual([]);
});

test("what was finished goes when its board is left: nothing is cut off or dropped", async () => {
  const { run, answered } = answering();
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  run.set(BoardScene.scene, scene(thing("stove", 1, "a0")), { board: "sketch" });
  await draw(run, { id: "plans" });
  const release = run.hold(BoardScene.commit);
  await act(async () => editor().finish([thing("note", 2, "a0")]));
  await act(async () => editor().finish([thing("box", 1, "a1")]));
  await act(async () => rowOf("Kitchen sketch")?.click());
  await act(async () => release());
  expect(answered).toEqual([["note"], ["box"]]);
  expect(commits(run.calls)).toEqual([
    { board: "plans", things: ["note@2"] },
    { board: "plans", things: ["box@1"] },
  ]);
});

test("what was finished goes when the window closes", async () => {
  const { run, answered } = answering();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await draw(run, { id: "plans" });
  const release = run.hold(BoardScene.commit);
  await act(async () => editor().finish([thing("note", 2, "a0")]));
  await act(async () => editor().finish([thing("box", 1, "a1")]));
  await act(async () => root?.unmount());
  root = undefined;
  await act(async () => release());
  expect(answered).toEqual([["note"], ["box"]]);
});

test("a stroke begun behind a waiting commit is not sent with the change before it", async () => {
  const { run } = answering();
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await draw(run, { id: "plans" });
  const release = run.hold(BoardScene.commit);
  await act(async () => editor().finish([thing("note", 2, "a0")]));
  await act(async () => editor().finish([thing("box", 1, "a1")]));
  await act(async () => editor().drag([thing("arrow", 1, "a2")]));
  await act(async () => release());
  expect(commits(run.calls)).toEqual([
    { board: "plans", things: ["note@2"] },
    { board: "plans", things: ["box@1"] },
  ]);
});

test("a lost change whose stored copy comes after the answer takes it when it comes", async () => {
  const { run } = answering((ids) => ids.filter((id) => id === "note"));
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  await draw(run, { id: "plans" });
  await act(async () => editor().finish([thing("note", 3, "a0")]));
  expect(shown(editor(), "note")).toBe("3/3");
  await act(async () =>
    run.set(BoardScene.scene, scene(thing("note", 4, "a0")), { board: "plans" }),
  );
  expect(shown(editor(), "note")).toBe("4/4");
});

test("a board opened again shows what still waits to be sent, and why it waits", async () => {
  const run = testWindowPort();
  run.fail(BoardScene.commit, { code: "BOARD_FULL", message: "This board is full." });
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0")), { board: "plans" });
  run.set(BoardScene.scene, scene(thing("stove", 1, "a0")), { board: "sketch" });
  await draw(run, { id: "plans" });
  await act(async () => editor().finish([thing("box", 1, "a1")]));
  await act(async () => rowOf("Kitchen sketch")?.click());
  await act(async () => rowOf("Launch plans")?.click());
  expect(onBoard()).toEqual(["note", "box"]);
  expect(container.textContent).toContain("This board is full.");
});

test("opening a board sends nothing and bumps no version; what the editor tidies as it opens goes once", async () => {
  const { run } = answering();
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(thing("note", 1, "a0"), thing("box", 4, "a1")), {
    board: "plans",
  });
  // An empty text, which the editor marks deleted, with a new version, as it opens it.
  run.set(
    BoardScene.scene,
    scene(thing("stove", 1, "a0"), thing("blank", 1, "a1", { type: "text", text: "" })),
    { board: "sketch" },
  );
  await draw(run, { id: "plans" });
  expect(onBoard()).toEqual(["note", "box"]);
  expect([shown(editor(), "note"), shown(editor(), "box")]).toEqual(["1/1", "4/4"]);
  // Selecting is a finished change of the selection alone.
  await act(async () => editor().choose(["note"]));
  expect(commits(run.calls)).toEqual([]);
  await act(async () => rowOf("Kitchen sketch")?.click());
  expect(onBoard()).toEqual(["stove"]);
  expect(commits(run.calls).map((each) => each.things.map((thing) => thing.split("@")[0]))).toEqual(
    [["blank"]],
  );
});

test("making a board that fails says so beside New board when boards are there", async () => {
  const run = testWindowPort();
  run.fail(Boards.create, { code: "UNEXPECTED", message: "Draw couldn't make the board." });
  run.set(Boards.state, { boards: [plans] });
  run.set(BoardScene.scene, scene(), { board: "plans" });
  await draw(run, { id: "plans" });
  await act(async () => button("New board").click());
  const said = container.querySelector('nav[aria-label="Boards"] [role="alert"]');
  expect(said?.textContent).toBe("Draw couldn't make the board.");
});

test("a second name given while the first waits goes after it, shown until it does", async () => {
  const run = testWindowPort();
  answerBoardOps(run);
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(), { board: "plans" });
  await draw(run, { id: "plans" });
  const name = async (title: string) => {
    await act(async () =>
      button(
        `Options for ${rowOf("Kitchen")?.querySelector(".draw-board-title")?.textContent}`,
      ).click(),
    );
    await act(async () => entry("Rename board…").click());
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Board name"]');
    if (!field) throw new Error("The name's field shows");
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      set?.call(field, title);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
  };
  const release = run.hold(Boards.rename);
  await name("Kitchen, take two");
  await name("Kitchen, take three");
  expect(rowOf("Kitchen")?.textContent).toContain("Kitchen, take three");
  await act(async () => release());
  expect(run.callsOf(Boards.rename)).toEqual([
    { board: "sketch", title: "Kitchen, take two" },
    { board: "sketch", title: "Kitchen, take three" },
  ]);
});

test("a name that fails says so on its board until that board's name is saved or let go", async () => {
  const run = testWindowPort();
  run.on(Boards.rename, ({ board }) => {
    if (board === "sketch") {
      throw testFailure({ code: "STORE_FAILED", message: "Draw couldn't save this." });
    }
    return "Renamed.";
  });
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(), { board: "plans" });
  await draw(run, { id: "plans" });
  const name = async (row: string, title: string) => {
    await act(async () => button(`Options for ${row}`).click());
    await act(async () => entry("Rename board…").click());
    const field = container.querySelector<HTMLInputElement>('input[aria-label="Board name"]');
    if (!field) throw new Error("The name's field shows");
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      set?.call(field, title);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
  };
  const release = run.hold(Boards.rename);
  await name("Kitchen sketch", "Kitchen, take two");
  await name("Launch plans", "Launch, take two");
  await act(async () => release());
  expect(run.callsOf(Boards.rename)).toEqual([
    { board: "sketch", title: "Kitchen, take two" },
    { board: "plans", title: "Launch, take two" },
  ]);
  // The other board's name saved; this one's failure stays, on its own row.
  const said = () =>
    [...container.querySelectorAll('nav[aria-label="Boards"] [role="alert"]')].map((each) => [
      each.closest("li")?.querySelector(".draw-board-title")?.textContent,
      each.textContent,
    ]);
  expect(said()).toEqual([["Kitchen sketch", "Draw couldn't save this."]]);
  await act(async () => button("Dismiss").click());
  expect(said()).toEqual([]);
});

test("confirming a board rename by key returns focus at once and never steals it from a later rename", async () => {
  const run = testWindowPort();
  run.on(Boards.rename, () => "Renamed.");
  run.set(Boards.state, { boards: [plans, sketch] });
  run.set(BoardScene.scene, scene(), { board: "plans" });
  await draw(run, { id: "plans" });

  const kitchenRow = button("Options for Kitchen sketch").closest("li");
  if (!kitchenRow) throw new Error("Kitchen sketch row not found");

  // Hold animation frames until the second rename opens so any deferred focus
  // callback from the first rename would fire while the second field is active.
  const frames: FrameRequestCallback[] = [];
  const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.push(cb);
    return frames.length;
  });
  try {
    await act(async () => button("Options for Kitchen sketch").click());
    await act(async () => entry("Rename board…").click());
    const first = container.querySelector<HTMLInputElement>('input[aria-label="Board name"]');
    if (!first) throw new Error("First rename field did not show");
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      set?.call(first, "Kitchen, updated");
      first.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      first.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
    // Focus returns to the row button before any animation frame runs.
    const rowButton = kitchenRow.querySelector<HTMLButtonElement>("button.draw-board-open");
    expect(rowButton).not.toBeNull();
    expect(document.activeElement).toBe(rowButton);

    // Opening another board's rename field keeps focus even after held frames flush.
    await act(async () => button("Options for Launch plans").click());
    await act(async () => entry("Rename board…").click());
    while (frames.length > 0) {
      const batch = frames.splice(0);
      await act(async () => {
        for (const cb of batch) cb(performance.now());
      });
    }
    const second = container.querySelector<HTMLInputElement>('input[aria-label="Board name"]');
    expect(second).not.toBeNull();
    expect(document.activeElement).toBe(second);
  } finally {
    raf.mockRestore();
  }
});
