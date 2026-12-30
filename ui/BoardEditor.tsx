import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, ExcalidrawImperativeAPI, PhoneUI } from "@excalidraw/excalidraw/types";
import {
  useCall,
  useComputer,
  useLastingCall,
  useLive,
  useMatterVariables,
  useRead,
} from "@matter/sdk/window";
import { Button, ListState, ProblemNotice, useInHand } from "@matter/ui";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BoardScene, Boards, type Scene } from "../src/service.js";
import { LiveItemsSheet, useLiveItems } from "./LiveItems.js";
import { useMedia } from "./media.js";
import { takeStored, underway } from "./merge.js";
import { outbox, selections } from "./outbox.js";
import { type BoardActs, PhoneBoard } from "./PhoneBoard.js";
import { opening, revisions, type Stored, selection } from "./scene.js";

/** One board in the editor, live: its content from `BoardScene.scene`,
 * what the person finished to the board's outbox, their selection to
 * `select`. `still` draws it to look at, with no controls and no input. Each
 * board has a read and an editor of its own, so a read's last value never
 * crosses into another board. */
export function BoardEditor({
  board,
  still = false,
  open,
  acts,
}: {
  board: string;
  still?: boolean;
  /** Shows another board in this place, where the place can. */
  open?: (board: string) => void;
  /** The board's own acts, for its page's "…" in the hand. */
  acts?: BoardActs;
}) {
  return <BoardRead key={board} board={board} still={still} open={open} acts={acts} />;
}

/** The editor's menu on a board: Export image, Keyboard shortcuts where
 * there are keys to see them by (not where nothing hovers: a phone's, a
 * tablet's), and Clear the board. */
export function BoardMenu() {
  const keyless = useMedia("(hover: none)");
  return (
    <MainMenu>
      <MainMenu.DefaultItems.SaveAsImage />
      {!keyless && <MainMenu.DefaultItems.Help />}
      <MainMenu.DefaultItems.ClearCanvas />
    </MainMenu>
  );
}

/** The same element at every render: the editor redraws when its children differ. */
const BOARD_MENU = <BoardMenu />;

interface Parts {
  board: string;
  still: boolean;
  open: ((board: string) => void) | undefined;
  acts: BoardActs | undefined;
}
const NO_ACTS: BoardActs = [];

function BoardRead({ board, still, open, acts }: Parts) {
  const read = useRead(BoardScene.scene, { board });
  if (read.kind === "failed") return <ListState>{read.problem.message}</ListState>;
  const scene =
    read.kind === "ready" ? read.value : read.kind === "loading" ? read.last : undefined;
  if (!scene) return still ? null : <ListState tone="loading">Opening the board</ListState>;
  return <Editor board={board} scene={scene} still={still} open={open} acts={acts} />;
}

/** What Draw doesn't offer, turned off through the editor's own props:
 * changing the board's ground (the window shows through it), opening or
 * saving Excalidraw files, and pictures until they are saved. */
const UI_OPTIONS = {
  canvasActions: {
    changeViewBackgroundColor: false,
    loadScene: false,
    saveToActiveFile: false,
    export: false,
  },
  tools: { image: false },
} as const;
/** The whole board in view: clear of the editor's controls where it has
 * them, a little off the edges of a picture, and never past its real size. */
const fitted = (target: readonly OrderedExcalidrawElement[], still: boolean) => ({
  target,
  fit: "scale-down" as const,
  offsets: still ? { top: 12, right: 12, bottom: 12, left: 12 } : { ui: true as const },
});
/** No website is drawn on a board; a live item is valid by its reference. */
const NO_EMBEDS = () => false;
const TOO_LARGE = { message: "Something on this board is too large to keep." };

function Editor({ board, scene, still, open, acts = NO_ACTS }: Parts & { scene: Scene }) {
  // The board's computer (`on`, its installation of Draw for the page's
  // life), by which the outbox keeps what waits for it, and the commit that
  // reaches it from any device, waiting for it while it is away
  // (`ui/outbox.ts`).
  const computer = useComputer();
  const on = computer?.on ?? "";
  const ids = useLive(Boards.state, (state) => state.boards.map((each) => each.id).join(" "));
  const send = useLastingCall(BoardScene.commit);
  // What is stored, in the board's order, with what the board's outbox still
  // holds of the person's.
  const [initial] = useState(() => {
    const elements = opening<OrderedExcalidrawElement>(scene.things, outbox.lane(on, board));
    const shown = elements.filter((each) => !each.isDeleted);
    return {
      data: { elements, appState: { viewBackgroundColor: "transparent" } },
      // A board opens with all of it in view, clear of the controls, and
      // never larger than drawn.
      state: shown.length > 0 ? { viewport: fitted(shown, still) } : undefined,
    };
  });
  // This place, as the selection's owner tells places apart.
  const [place] = useState(() => ({}));
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const select = useCall(BoardScene.select, { latest: true });
  const lane = useSyncExternalStore(outbox.subscribe, () => outbox.lane(on, board));
  // One board has one selection, of the place last touched, by its computer.
  const selected = `${on} ${board}`;
  const theme = useMatterVariables()["color-scheme"]?.includes("light") ? "light" : "dark";
  // In the hand the tools are Matter's bar and the page's head, not the editor's own.
  const inHand = useInHand() && !still;
  const [adding, setAdding] = useState(false);
  const phone = useCallback(
    (ui: PhoneUI) => <PhoneBoard ui={ui} acts={acts} onAdd={() => setAdding(true)} />,
    [acts],
  );
  const live = useLiveItems({ api, board, still, Picture: BoardEditor, open });
  const [stored, setStored] = useState<Stored>(() => ({
    things: scene.things,
    revisions: revisions(scene.things),
  }));
  if (stored.things !== scene.things)
    setStored({ things: scene.things, revisions: revisions(scene.things, stored) });

  // The place shows the board while it is drawn, and tells the outbox what
  // the store holds, before anything is put.
  useEffect(() => outbox.show(on, board), [on, board]);
  useEffect(() => outbox.saw(on, board, stored.revisions), [on, board, stored]);
  // Its computer's boards end the lanes of boards gone.
  // the lanes of boards gone.
  useEffect(() => outbox.listed(on, ids ? ids.split(" ") : []), [on, ids]);

  // After every change here, every state and every answer: what the store
  // holds that beats what is shown is taken, and every thing that beats what
  // the store holds waits to be sent, but the text being typed. Nothing is
  // put while a gesture is under way.
  const sync = useEffectEvent((editor: ExcalidrawImperativeAPI) => {
    if (editor.isDestroyed) return;
    takeStored(editor, stored.things, stored.revisions);
    const state = editor.getAppState();
    if (still || underway(state)) return;
    const typing = state.editingTextElement?.id;
    outbox.put(
      on,
      board,
      editor.getSceneElementsIncludingDeleted().filter((each) => each.id !== typing),
      send,
    );
  });
  useEffect(() => {
    if (api) sync(api);
  }, [api, stored, lane]);

  // A board to look at stays whole in its picture, as the picture is sized
  // and as the board changes.
  useEffect(() => {
    if (!api || !still) return;
    // Fitted again only when the picture's size or the board's things
    // changed: fitting moves the view, which the editor also says as a change.
    let last = "";
    const fit = () => {
      if (api.isDestroyed) return;
      const shown = api.getSceneElementsIncludingDeleted().filter((each) => !each.isDeleted);
      const { width, height } = api.getAppState();
      const now = `${width}x${height}:${shown.length}:${shown.reduce((sum, each) => sum + each.version, 0)}`;
      if (now === last || shown.length === 0) return;
      last = now;
      api.setViewport({ ...fitted(shown, true), animation: false });
    };
    fit();
    return api.onChange(fit);
  }, [api, still]);

  // In the hand the board slides in with its page, and out of it by a finger:
  // the editor measures where it stands again once all of it is in sight, or
  // what is drawn lands where the page was.
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!api || !inHand || !frame.current) return;
    const watch = new IntersectionObserver(() => !api.isDestroyed && api.refresh(), {
      threshold: [0.9, 0.99, 1],
    });
    watch.observe(frame.current);
    return () => watch.disconnect();
  }, [api, inHand]);

  // An agent's ask to show things (`show`): the board goes to them, to all
  // of it when none are named, each time it is asked while this place shows
  // the board. What was asked before it opened moves nothing.
  const asked = useRef(scene.shown.asks);
  useEffect(() => {
    if (!api || still || scene.shown.asks === asked.current) return;
    asked.current = scene.shown.asks;
    const { things } = scene.shown;
    const all = api.getSceneElements();
    const target = things.length > 0 ? all.filter((each) => things.includes(each.id)) : all;
    if (target.length > 0) api.setViewport({ ...fitted(target, false), animation: true });
  }, [api, still, scene.shown]);

  // The board's selection is the one of the place last touched: a press
  // here makes it this place's, and the editor's next change says it.
  const changed = useEffectEvent((appState: AppState) => {
    const ids = selection(appState.selectedElementIds);
    if (selections.publishes(selected, place, ids)) void select.run({ board, ids });
  });
  useEffect(() => {
    if (!api || still) return;
    const off = api.onChange((_elements, appState) => {
      sync(api);
      changed(appState);
    });
    return () => {
      off();
      selections.gone(selected, place);
    };
  }, [api, selected, place, still]);
  const touched = () => {
    if (!still) selections.touch(selected, place);
  };

  const problem = lane.failed ?? (lane.tooLarge.size > 0 ? TOO_LARGE : undefined);
  // What was drawn and hasn't reached its computer yet is said, past a blink
  // (Matter's waiting line), until the store has answered for it.
  const saving = !problem && lane.waiting.size > 0;
  return (
    <div
      ref={frame}
      className="draw-editor"
      data-still={still || undefined}
      data-hand={inHand || undefined}
      onPointerDownCapture={touched}
      onKeyDownCapture={touched}
      {...live.drop}
    >
      <Excalidraw
        initialData={initial.data}
        {...(initial.state ? { initialState: initial.state } : {})}
        onInitialize={setApi}
        theme={theme}
        viewModeEnabled={still}
        interaction={!still}
        ui={!still}
        aiEnabled={false}
        validateEmbeddable={NO_EMBEDS}
        UIOptions={UI_OPTIONS}
        {...live.editor}
        {...(inHand && { renderPhoneUI: phone })}
      >
        {/* A board to look at has no controls, its menu among them. */}
        {!still && !inHand && BOARD_MENU}
      </Excalidraw>
      {adding && api && <LiveItemsSheet api={api} board={board} onClose={() => setAdding(false)} />}
      {!still && (
        <div className="draw-said" aria-live="polite">
          {saving && (
            <ListState tone="loading" className="draw-said-saving">
              {!computer
                ? "Not saved yet."
                : computer.reached === false
                  ? `Waiting to save on ${computer.name}.`
                  : `Not saved on ${computer.name} yet.`}
            </ListState>
          )}
          {problem && (
            <div className="draw-said-line">
              <ProblemNotice className="draw-said-problem" problem={problem} />
              {lane.failed && (
                <Button size="xs" onClick={() => outbox.retry(on, board)}>
                  Try saving again
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
