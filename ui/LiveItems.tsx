// Live items on a board, as the window draws, adds and uses them. A tile is
// a small window on the board: its head names the item and is where it is
// selected and moved; under it is the owner's view, which a press uses. At
// rest the tile is a picture of the item: its head over its owner's preview,
// laid out at one width and shown at the tile's, so each tile has its item's
// shape and resizes as a picture does. Used, the tile fills the board's view
// and the view is the item's pane, until Done, a press on the head or a press
// outside, which goes back where the person was. Items come from the
// toolbar's Add from a quark, or dropped on the board from anywhere in
// Matter. The editor's part (which press does what, a tile mounted only in
// view, never rotated, as tall as its picture) is in `editor/`, listed in
// `EDITOR.md`.

import { LIVE_HEAD, LIVE_WIDE, liveHeadScale, type OnDuplicateData } from "@excalidraw/element";
import type {
  ExcalidrawElement,
  ExcalidrawEmbeddableElement,
  NonDeleted,
} from "@excalidraw/element/types";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { type GluonRef, gluonKey } from "@matter/sdk";
import {
  Button,
  GluonBox,
  GluonList,
  Icon,
  ModalBackdrop,
  ModalPanel,
  Tooltip,
  usePopover,
} from "@matter/ui";
import {
  type ComponentType,
  type DragEvent,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  adding,
  droppedItem,
  FULL,
  liveItemOf,
  liveItemsOn,
  panelAt,
  showsCard,
  type View,
  withoutLiveCopies,
} from "./live-items.js";
import { tileFor } from "./live-tile.js";

/** Draw's own board, as a live item of Draw's: drawn as a still picture,
 * whatever its size, so no board shows itself live and every circle ends. */
const isBoard = (gluon: GluonRef) => gluon.quark.id === "draw" && gluon.kind === "held-board";

/** What the editor needs of the window for live items, stable across renders. */
export function useLiveItems({
  api,
  board,
  still,
  Picture,
  open,
}: {
  api: ExcalidrawImperativeAPI | null;
  board: string;
  /** A board to look at draws each live item as its name, never its owner's view. */
  still: boolean;
  /** A board drawn still, for a board held on this one. */
  Picture: ComponentType<{ board: string; still: true }>;
  /** Shows another board in this place: what using a board held on this one does. */
  open?: ((board: string) => void) | undefined;
}) {
  /** Ends the use of whichever tile is in use. */
  const leave = useCallback(() => {
    api?.updateScene({ appState: { activeEmbeddable: null } });
  }, [api]);
  /** Gives a tile its picture's shape. */
  const fit = useCallback((id: string, tall: number) => api?.fitLiveItem(id, tall), [api]);
  const renderEmbeddable = useCallback(
    (element: NonDeleted<ExcalidrawEmbeddableElement>, appState: AppState) => {
      const gluon = liveItemOf(element);
      if (!gluon) return null;
      const on =
        appState.activeEmbeddable?.element.id === element.id
          ? appState.activeEmbeddable.state
          : undefined;
      const scale = (element.width * appState.zoom.value) / LIVE_WIDE;
      return (
        <LiveTile
          id={element.id}
          gluon={gluon}
          card={still || showsCard(scale)}
          active={on === "active"}
          hovered={on === "hover"}
          scale={scale}
          tall={(element.height / element.width) * LIVE_WIDE}
          Picture={Picture}
          leave={leave}
          fit={fit}
        />
      );
    },
    [still, Picture, leave, fit],
  );
  const renderToolbarEnd = useCallback(
    () => (api ? <AddFromQuark api={api} board={board} /> : null),
    [api, board],
  );
  const onDuplicate = useCallback(
    (next: readonly ExcalidrawElement[], _prev: unknown, data: OnDuplicateData) =>
      withoutLiveCopies(next, data.duplicateElements),
    [],
  );

  // Using a tile. A board held on this one is a door: using it shows that
  // board here. Any other item is used with its tile filling the board's
  // view (a pane is laid out at its size on screen, so it is given the room
  // to be used in), and the board goes back where the person was once they
  // leave it, unless they moved on meanwhile.
  useEffect(() => {
    if (!api || still) return;
    let using: string | undefined;
    let last: string | undefined;
    let home: Place | undefined;
    let back: ReturnType<typeof setTimeout> | undefined;
    const off = api.onChange((_elements, state) => {
      const active =
        state.activeEmbeddable?.state === "active" ? state.activeEmbeddable.element : undefined;
      if (active?.id === using) return;
      using = active?.id;
      clearTimeout(back);
      const gluon = active && liveItemOf(active);
      if (active && gluon) {
        if (isBoard(gluon) && open) {
          api.updateScene({ appState: { activeEmbeddable: null } });
          open(gluon.id);
          return;
        }
        last = active.id;
        const from = wentTo(api, active);
        home ??= from;
        return;
      }
      // Leaving one tile for another comes as a leave, then a use: wait for it.
      back = setTimeout(() => {
        const tile = api.getSceneElements().find((each) => each.id === last);
        if (home && tile && inView(api, tile)) backTo(api, home);
        home = undefined;
      }, 150);
    });
    return () => {
      off();
      clearTimeout(back);
    };
  }, [api, still, open]);

  // An item dropped on the board, from a list or a message box anywhere in
  // Matter, lands where it was dropped.
  const drop = useMemo(() => {
    if (!api || still) return {};
    const carries = (event: DragEvent) => event.dataTransfer.types.includes(ITEM_DRAG);
    return {
      onDragOverCapture: (event: DragEvent) => {
        if (!carries(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "copy";
      },
      onDropCapture: (event: DragEvent) => {
        if (!carries(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const gluon = droppedItem(event.dataTransfer.getData(ITEM_DRAG));
        if (!gluon) return;
        const state = api.getAppState();
        addLiveItem(api, gluon, {
          x: (event.clientX - state.offsetLeft) / state.zoom.value - state.scrollX,
          y: (event.clientY - state.offsetTop) / state.zoom.value - state.scrollY,
        });
      },
    };
  }, [api, still]);

  return { editor: { renderEmbeddable, renderToolbarEnd, onDuplicate }, drop };
}

/** How Matter carries an item being dragged between its lists, message boxes
 * and windows: the item's reference as JSON (`src/ui/gluons/dragging.ts` in
 * Matter, which the kit doesn't export yet). */
const ITEM_DRAG = "application/x-matter-gluon";

/** Where the person is on the board. */
interface Place {
  readonly scrollX: number;
  readonly scrollY: number;
  readonly zoom: number;
}

/** The room on the board clear of its controls, in pixels. */
const roomOf = (api: ExcalidrawImperativeAPI) => {
  const state = api.getAppState();
  const taken = api.getViewportOffsets({ padding: 16 });
  return {
    left: taken.left ?? 0,
    top: taken.top ?? 0,
    right: state.width - (taken.right ?? 0),
    bottom: state.height - (taken.bottom ?? 0),
  };
};

/** The zoom a tile is used at: the one it fills the room at, whatever its
 * size on the board, so its pane has the room to be used in. */
const zoomFor = (api: ExcalidrawImperativeAPI, tile: ExcalidrawElement) => {
  const room = roomOf(api);
  return Math.min((room.right - room.left) / tile.width, (room.bottom - room.top) / tile.height);
};

/** Whether the tile is whole in the room, at the zoom it is used at. */
const inView = (api: ExcalidrawImperativeAPI, tile: ExcalidrawElement) => {
  const state = api.getAppState();
  const zoom = state.zoom.value;
  const room = roomOf(api);
  const left = (tile.x + state.scrollX) * zoom;
  const top = (tile.y + state.scrollY) * zoom;
  return (
    Math.abs(zoom - zoomFor(api, tile)) < 0.01 &&
    left >= room.left - 1 &&
    top >= room.top - 1 &&
    left + tile.width * zoom <= room.right + 1 &&
    top + tile.height * zoom <= room.bottom + 1
  );
};

/** Brings the board to `tile` at the size it is used at, unless it is there:
 * answers where the person was when it moved them. */
const wentTo = (api: ExcalidrawImperativeAPI, tile: ExcalidrawElement): Place | undefined => {
  if (inView(api, tile)) return undefined;
  const { scrollX, scrollY, zoom } = api.getAppState();
  api.setViewport({
    target: tile,
    fit: "contain",
    offsets: { ui: { padding: 16 } },
    animation: true,
  });
  return { scrollX, scrollY, zoom: zoom.value };
};

/** Takes the person back to `place`. */
const backTo = (api: ExcalidrawImperativeAPI, place: Place) => {
  const { width, height } = api.getAppState();
  api.setViewport({
    target: {
      x: -place.scrollX,
      y: -place.scrollY,
      width: width / place.zoom,
      height: height / place.zoom,
    },
    fit: "contain",
    animation: true,
  });
};

/** Where a view takes what is typed as its main thing: a terminal, a message
 * box. Not a field such as a page's address, which typing would overwrite. */
const TYPED_IN = 'textarea, [contenteditable]:not([contenteditable="false"])';

/** What its owner drew of an item, in Matter's slot: not Matter's own line
 * while it waits for the owner, or says why it can't show. Matter's class,
 * which the kit doesn't name: without it a tile keeps the shape it has. */
const DRAWN = '.quark-slot-view:not([role="status"])';

/** The widest a held board's canvas gets, in the screen's own pixels: a tile
 * larger than that enlarges its picture. */
const WIDEST = 3840;

/** One live item's tile. At rest it is a picture of the item: its head, with
 * the item's name as Matter stamped it and whose it is, over its owner's
 * preview, laid out `LIVE_WIDE` wide and shown at `scale`; and the tile is
 * made as tall as that picture (`fit`), from `tall`, its height now in the
 * picture's pixels. Far out, its name alone. In use, it holds the keys, its
 * owner's pane has the whole tile under the head, and the head offers Done. */
const LiveTile = memo(
  function LiveTile({
    id,
    gluon,
    card,
    active,
    hovered,
    scale,
    tall,
    Picture,
    leave,
    fit,
  }: {
    id: string;
    gluon: GluonRef;
    card: boolean;
    active: boolean;
    hovered: boolean;
    scale: number;
    tall: number;
    Picture: ComponentType<{ board: string; still: true }>;
    leave(): void;
    fit(id: string, tall: number): void;
  }) {
    const tile = useRef<HTMLDivElement>(null);
    const body = useRef<HTMLDivElement>(null);
    const preview = useRef<HTMLDivElement>(null);
    const board = isBoard(gluon);
    // The preview's own height, once its owner has drawn it. A board's
    // picture has none of its own and takes its tile's.
    const [drawn, setDrawn] = useState<number>();
    // Measured again whenever the preview is mounted again, which `active`
    // and `card` decide.
    useLayoutEffect(() => {
      const whole = preview.current;
      if (!whole) return;
      const measure = () => {
        if (whole.querySelector(DRAWN)) setDrawn(whole.offsetHeight);
      };
      measure();
      if (typeof ResizeObserver === "undefined") return;
      const resized = new ResizeObserver(measure);
      resized.observe(whole);
      return () => resized.disconnect();
    }, [active, card]);
    useEffect(() => {
      if (drawn !== undefined && Math.abs(LIVE_HEAD + drawn - tall) >= 0.5)
        fit(id, LIVE_HEAD + drawn);
    }, [drawn, tall, id, fit]);
    // A board is drawn in pixels: the scale it is laid out at is kept until
    // its tile is a quarter larger or under half of it, so a zoom seldom
    // draws it again and leaves it sharp.
    const sharp = Math.min(scale, WIDEST / (LIVE_WIDE * window.devicePixelRatio));
    const [laid, setLaid] = useState(sharp);
    if (sharp > laid * 1.25 || sharp < laid / 2) setLaid(sharp);
    // Kept as the tile is zoomed and pointed at, which draws it again: only
    // the picture's scale changes then, not what is in it.
    const view = useMemo(
      () => (board ? <Picture board={gluon.id} still /> : <GluonBox gluon={gluon} />),
      [board, gluon, Picture],
    );
    // In use, what is typed goes to the item, never to the board: to where
    // it takes text when it has such a place (a terminal, a message box),
    // else to the tile, from where Tab reaches its controls (not to its first
    // control: Enter uses a tile, and a second Enter would press it). A tile
    // used from far out is its name alone until the board reaches it, so its
    // view takes the keyboard once it is drawn. Left, the keyboard is the
    // board's again: a web page keeps the focus as it goes back to its own
    // window, and the board's keys went there with it.
    const used = useRef(false);
    useEffect(() => {
      const view = body.current;
      if (active) {
        used.current = true;
        if (view && !view.contains(document.activeElement))
          (view.querySelector<HTMLElement>(TYPED_IN) ?? view).focus();
        return;
      }
      if (!used.current) return;
      used.current = false;
      const board = tile.current?.closest<HTMLElement>(".excalidraw-container");
      if (!board) return;
      // Matter takes the keyboard off the board once more as the page
      // settles in its own window (seen: 6 ms after the board had it), so
      // for a second the board takes it back whenever it goes nowhere.
      let turns = 0;
      const back = (event: FocusEvent) => {
        if (event.relatedTarget === null && turns++ < 4) queueMicrotask(() => board.focus());
      };
      board.addEventListener("focusout", back);
      const over = setTimeout(() => board.removeEventListener("focusout", back), 1000);
      const on = document.activeElement;
      // Not from where the person went on their own: only off the item, or nowhere.
      if (!on || on === document.body || on.tagName === "WEBVIEW" || tile.current?.contains(on))
        board.focus();
      return () => {
        clearTimeout(over);
        board.removeEventListener("focusout", back);
      };
    }, [active, card]);
    if (card)
      return (
        <div ref={tile} className="draw-live draw-live-card" title={gluon.title}>
          <span className="draw-live-card-name">{gluon.title}</span>
        </div>
      );
    // The head at rest is its picture's, enlarged on a small tile so the
    // name stays readable; in use it is as large as Matter's own.
    const big = active ? 1 : liveHeadScale(scale);
    const head = (
      <div className="draw-live-head-room" style={{ height: LIVE_HEAD * big }}>
        {/* In use, a press on the head goes back to arranging, as Done does. */}
        <div
          className="draw-live-head"
          style={{
            width: active ? undefined : (LIVE_WIDE * scale) / big,
            height: LIVE_HEAD,
            transform: active ? undefined : `scale(${big})`,
          }}
          onPointerDown={active ? leave : undefined}
        >
          <span className="draw-live-name" title={gluon.title}>
            {gluon.title}
          </span>
          <span className="draw-live-owner">{gluon.quark.title}</span>
          {active && (
            <Button size="xs" variant="ghost" className="draw-live-done" onClick={leave}>
              Done
            </Button>
          )}
        </div>
      </div>
    );
    // Matter's two places for an item: its pane, for using, while the tile
    // is used; its preview, for looking, until then. A page's pane is drawn
    // above everything in the window, so it would lie over the board's
    // menus, and takes the page from wherever else it shows; its preview is
    // a picture and takes nothing.
    if (active)
      return (
        <div ref={tile} className="draw-live" data-active>
          {head}
          <div ref={body} className="draw-live-body" tabIndex={-1}>
            <GluonBox gluon={gluon} fill />
          </div>
        </div>
      );
    const roomAt = (at: number) => Math.max(1, tall * at - LIVE_HEAD * liveHeadScale(at));
    const wide = board ? LIVE_WIDE * laid : LIVE_WIDE;
    const high = board ? roomAt(laid) : drawn;
    // The preview whole in the room under the head: at the picture's scale,
    // or the little less that fits when the head is enlarged.
    const full = (LIVE_WIDE * scale) / wide;
    const shown = high ? Math.min(full, roomAt(scale) / high) : full;
    return (
      <div ref={tile} className="draw-live" data-hover={hovered || undefined}>
        {head}
        {/* At rest its owner's view takes no press, no key and no focus: a
            view that focuses itself as it is drawn (a terminal) would take
            the board's keys. */}
        <div ref={body} className="draw-live-body" tabIndex={-1} inert>
          <div
            ref={board ? undefined : preview}
            className="draw-live-preview"
            style={{
              width: wide,
              height: board ? high : undefined,
              transform: `translateX(${(wide * (full - shown)) / 2}px) scale(${shown})`,
            }}
          >
            {/* Matter frames a preview on the window's ground: that
                frame's line lies just outside, so the tile's edge is the
                only one. */}
            {board ? view : <div className="draw-live-unframed">{view}</div>}
          </div>
        </div>
      </div>
    );
  },
  (before, after) =>
    before.id === after.id &&
    gluonKey(before.gluon) === gluonKey(after.gluon) &&
    before.gluon.title === after.gluon.title &&
    before.gluon.quark.title === after.gluon.quark.title &&
    before.card === after.card &&
    before.active === after.active &&
    before.hovered === after.hovered &&
    before.scale === after.scale &&
    before.tall === after.tall &&
    before.Picture === after.Picture &&
    before.leave === after.leave &&
    before.fit === after.fit,
);

/** The board's live items, as the editor has them now. */
function useOnBoard(api: ExcalidrawImperativeAPI) {
  const [store] = useState(() => {
    let items: GluonRef[] = liveItemsOn(api.getSceneElements());
    let keys = items.map(gluonKey).join("\n");
    return {
      subscribe: (heard: () => void) =>
        api.onChange((elements) => {
          const now = liveItemsOn(elements);
          const nowKeys = now.map(gluonKey).join("\n");
          if (nowKeys === keys) return;
          items = now;
          keys = nowKeys;
          heard();
        }),
      get: () => items,
    };
  });
  return useSyncExternalStore(store.subscribe, store.get);
}

/** What the person sees of the board, as `adding` reads it. */
const viewOf = (api: ExcalidrawImperativeAPI): View => {
  const state = api.getAppState();
  return {
    width: state.width,
    height: state.height,
    scrollX: state.scrollX,
    scrollY: state.scrollY,
    zoom: state.zoom.value,
  };
};

/** Puts `gluon` on the board, around `at` when it was dropped there, else in
 * the middle of the view, or brings the person to its tile when it is there
 * already; answers whether the board was full. */
export const addLiveItem = (
  api: ExcalidrawImperativeAPI,
  gluon: GluonRef,
  at?: { readonly x: number; readonly y: number },
) => {
  const things = api.getSceneElementsIncludingDeleted();
  const add = adding(things, gluon, viewOf(api), at);
  if (add.kind === "full") return "full" as const;
  if (add.kind === "there") {
    const tile = things.find((thing) => thing.id === add.id);
    if (tile) api.setViewport({ target: tile, fit: "none", animation: true });
    api.selection.select(add.id);
    return "there" as const;
  }
  const { spot, back } = add;
  const before = back === undefined ? undefined : things.find((thing) => thing.id === back);
  const tile = tileFor(gluon, spot, before);
  api.updateScene({
    elements: before
      ? things.map((thing) => (thing.id === tile.id ? tile : thing))
      : [...things, tile],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.selection.select(tile.id);
  return "placed" as const;
};

/** Takes `gluon`'s tile off the board; the item stays its owner's. */
const removeLiveItem = (api: ExcalidrawImperativeAPI, gluon: GluonRef) => {
  const key = gluonKey(gluon);
  const things = api.getSceneElementsIncludingDeleted();
  api.updateScene({
    elements: things.map((thing) => {
      const held = thing.isDeleted ? undefined : liveItemOf(thing);
      return held && gluonKey(held) === key ? newElementWith(thing, { isDeleted: true }) : thing;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
};

/** The toolbar's Add from a quark: Matter's list of the board's live items,
 * whose Add puts one in the middle of the view. The list is drawn on the
 * board, not in the toolbar, which clips what it holds once a narrow board
 * moves it to its foot; `panelAt` says where. */
function AddFromQuark({ api, board }: { api: ExcalidrawImperativeAPI; board: string }) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // The board the list is drawn on, and where on it, while it is open.
  const [placed, setPlaced] = useState<{ on: Element; at: ReturnType<typeof panelAt> }>();
  const close = useCallback(() => {
    setOpen(false);
    setFull(false);
  }, []);
  usePopover([button, panel], open, close, () => {
    close();
    button.current?.focus();
  });
  // Opened to add: Matter's picker is open at once, its search ready, so an
  // item is one press and a few letters away. (The list has no way to be
  // opened with its picker; "Add from a quark" is its button's name in the contract.)
  const listed = placed !== undefined;
  useEffect(() => {
    if (listed)
      panel.current
        ?.querySelector<HTMLButtonElement>('button[aria-label="Add from a quark"]')
        ?.click();
  }, [listed]);
  useLayoutEffect(() => {
    const on = button.current?.closest(".draw-editor");
    if (!open || !on) return setPlaced(undefined);
    const place = () => {
      const from = button.current?.getBoundingClientRect();
      if (from) setPlaced({ on, at: panelAt(from, on.getBoundingClientRect()) });
    };
    place();
    // The board resized, which can move the toolbar to its other end.
    const resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(place);
    resized?.observe(on);
    return () => resized?.disconnect();
  }, [open]);
  return (
    <div className="draw-add">
      <Tooltip label="Add from a quark">
        <button
          ref={button}
          type="button"
          className="ToolIcon_type_button ToolIcon_size_medium ToolIcon_type_button--show ToolIcon"
          aria-label="Add from a quark"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <div className="ToolIcon__icon" aria-hidden="true">
            <Icon name="gluon" />
          </div>
        </button>
      </Tooltip>
      {placed &&
        createPortal(
          <div
            ref={panel}
            className="draw-add-panel"
            role="dialog"
            aria-label="Live items"
            style={placed.at}
          >
            <LiveItemsList api={api} board={board} onFull={setFull} onDone={close} />
            {full && (
              <p className="draw-add-full" role="status">
                {FULL}
              </p>
            )}
          </div>,
          placed.on,
        )}
    </div>
  );
}

/** In the hand, the board's live items in a sheet, to add one from a quark. */
export function LiveItemsSheet({
  api,
  board,
  onClose,
}: {
  api: ExcalidrawImperativeAPI;
  board: string;
  onClose(): void;
}) {
  const [full, setFull] = useState(false);
  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel aria-label="Live items" width="narrow">
        <LiveItemsList api={api} board={board} onFull={setFull} onDone={onClose} />
        {full && (
          <p className="draw-add-full" role="status">
            {FULL}
          </p>
        )}
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** Matter's list of what the board holds. To take Matter's own picker in its
 * place, swap this one component. */
function LiveItemsList({
  api,
  board,
  onFull,
  onDone,
}: {
  api: ExcalidrawImperativeAPI;
  board: string;
  onFull(full: boolean): void;
  /** An item was put on the board, or was there already: the person has it. */
  onDone(): void;
}) {
  const held = useOnBoard(api);
  return (
    <GluonList
      held={held}
      listKey={`draw-board-${board}`}
      label="Live items"
      // A board is never on itself.
      holder={{ kind: "held-board", id: board }}
      onChange={(next) => {
        const before = new Set(held.map(gluonKey));
        const after = new Set(next.map(gluonKey));
        let full = false;
        for (const gluon of held) if (!after.has(gluonKey(gluon))) removeLiveItem(api, gluon);
        for (const gluon of next) {
          if (before.has(gluonKey(gluon))) continue;
          if (addLiveItem(api, gluon) === "full") full = true;
          else onDone();
        }
        onFull(full);
      }}
    />
  );
}
