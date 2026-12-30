// A board's controls in the hand: its tools in Matter's bar, Undo as the head's glyph, the rest
// in the page's "…". The editor draws this in place of its own narrow toolbar, menu and top row
// (`renderPhoneUI`), as often as it drew those: never as a finger draws or moves the board.
import { applyDarkModeFilter, STROKE_WIDTH_KEYS, THEME } from "@excalidraw/common";
import {
  actionChangeBackgroundColor,
  actionChangeStrokeColor,
  actionChangeStrokeWidth,
  actionClearCanvas,
} from "@excalidraw/excalidraw/actions";
import { resolveColorTarget } from "@excalidraw/excalidraw/actions/colorTargets";
import type { ActionName } from "@excalidraw/excalidraw/actions/types";
import { HistoryChangedEvent } from "@excalidraw/excalidraw/history";
import { useEmitter } from "@excalidraw/excalidraw/hooks/useEmitter";
import type { AppState, PhoneUI, ToolType } from "@excalidraw/excalidraw/types";
import {
  ActionMenu,
  ConfirmModal,
  type IconName,
  type MenuAction,
  ModalBackdrop,
  ModalPanel,
  Segmented,
  useActionMenu,
  WindowActions,
  WindowDock,
} from "@matter/ui";
import { type ReactNode, useEffect, useState } from "react";
import { type ToolGlyph, ToolIcon } from "./tool-icons.js";

type Act = MenuAction<{ readonly icon: IconName }>;

/** A board's own acts, which the page has: its name, and deleting it. */
export type BoardActs = readonly Act[];

interface Tool {
  readonly type: ToolType;
  readonly label: string;
  readonly glyph: ToolGlyph;
}
const SELECT: Tool = { type: "selection", label: "Select", glyph: "select" };
const PEN: Tool = { type: "freedraw", label: "Pen", glyph: "pen" };
const TEXT: Tool = { type: "text", label: "Text", glyph: "text" };
const ERASER: Tool = { type: "eraser", label: "Eraser", glyph: "eraser" };
const RECTANGLE: Tool = { type: "rectangle", label: "Rectangle", glyph: "rectangle" };
/** What the one shape tool stands for: the last used, the others in its menu. */
const SHAPES: readonly Tool[] = [
  RECTANGLE,
  { type: "ellipse", label: "Ellipse", glyph: "ellipse" },
  { type: "diamond", label: "Diamond", glyph: "diamond" },
  { type: "arrow", label: "Arrow", glyph: "arrow" },
  { type: "line", label: "Line", glyph: "line" },
  { type: "stickynote", label: "Sticky note", glyph: "note" },
  { type: "frame", label: "Frame", glyph: "frame" },
];

const WIDTHS = { thin: "Thin", medium: "Medium", bold: "Bold" } as const;

export function PhoneBoard({
  ui: { app, actionManager, appState },
  acts,
  onAdd,
}: {
  readonly ui: PhoneUI;
  readonly acts: BoardActs;
  /** Opens the board's live items, to add one from a quark. */
  readonly onAdd: () => void;
}) {
  const run = (name: ActionName) => {
    const action = actionManager.actions[name];
    if (action) actionManager.executeAction(action, "ui");
  };
  const { isUndoStackEmpty, isRedoStackEmpty } = useEmitter(
    app.history.onHistoryChangedEmitter,
    new HistoryChangedEvent(app.history.isUndoStackEmpty, app.history.isRedoStackEmpty),
  );
  const [clearing, setClearing] = useState(false);
  const can = (name: ActionName) => {
    const action = actionManager.actions[name];
    return action !== undefined && actionManager.isActionEnabled(action);
  };
  const act = (name: ActionName, label: string, icon: IconName): readonly Act[] =>
    can(name) ? [{ label, icon, onSelect: () => run(name) }] : [];
  const picked = Object.keys(appState.selectedElementIds).length > 0;
  /** What can be done to what is selected: in the page's "…", and held on the board. */
  const selected: readonly Act[] = picked
    ? [
        ...act("duplicateSelection", "Duplicate", "copy"),
        ...act("group", "Group", "squareMenu"),
        ...act("ungroup", "Ungroup", "focus"),
        ...act("bringToFront", "Bring to front", "arrowUp"),
        ...act("sendToBack", "Send to back", "arrowDown"),
        {
          label: "Delete",
          icon: "delete",
          danger: true,
          onSelect: () => run("deleteSelectedElements"),
        },
      ]
    : [];
  return (
    <>
      {/* The bar's room, which a board brought into view keeps clear of. */}
      <div className="draw-room" data-viewport-ui="bottom" />
      {/* The outer edge is Back's: a finger that starts there draws nothing. */}
      <div className="draw-edge" />
      <WindowActions
        actions={[
          {
            label: "Undo",
            icon: "undo",
            disabled: isUndoStackEmpty ? "Nothing to undo" : undefined,
            onSelect: () => run("undo"),
          },
        ]}
        more={[
          [
            {
              label: "Redo",
              icon: "redo",
              disabled: isRedoStackEmpty ? "Nothing to redo" : undefined,
              onSelect: () => run("redo"),
            },
          ],
          selected,
          [
            { label: "Add from a quark", icon: "gluon", onSelect: onAdd },
            { label: "Show the whole board", icon: "focus", onSelect: () => run("zoomToFit") },
            ...(appState.penDetected
              ? [
                  {
                    label: "Draw with the pen only",
                    icon: "pencil" as const,
                    pressed: appState.penMode,
                    onSelect: () => app.togglePenMode(null),
                  },
                ]
              : []),
            {
              label: "Export image…",
              icon: "share",
              onSelect: () => app.setAppState({ openDialog: { name: "imageExport" } }),
            },
          ],
          [
            ...acts,
            { label: "Clear the board…", icon: "stopped", onSelect: () => setClearing(true) },
          ],
        ]}
      />
      <HeldMenu app={app} open={appState.contextMenu !== null && picked} acts={selected} />
      <Tools app={app} actionManager={actionManager} appState={appState} />
      {clearing && (
        <ConfirmModal
          title="Clear the board?"
          body="Everything on it goes. Undo brings it back."
          confirmLabel="Clear"
          destructive
          onCancel={() => setClearing(false)}
          onConfirm={() => {
            setClearing(false);
            actionManager.executeAction(actionClearCanvas, "ui");
          }}
        />
      )}
    </>
  );
}

/** A finger held on what is selected opens its acts, where the editor asks for its own menu. */
function HeldMenu({
  app,
  open,
  acts,
}: {
  readonly app: PhoneUI["app"];
  readonly open: boolean;
  readonly acts: readonly Act[];
}) {
  const menu = useActionMenu();
  const { ref } = menu.button;
  useEffect(() => {
    if (!open) return;
    app.setAppState({ contextMenu: null });
    ref.current?.click();
  }, [open, app, ref]);
  return (
    <>
      <button type="button" hidden {...menu.button} />
      <ActionMenu menu={menu} label="Selected" name="Selected" groups={[acts]} />
    </>
  );
}

/** Select, pen, shape, text, eraser and colour. */
function Tools({ app, actionManager, appState }: PhoneUI) {
  const active = appState.activeTool.type;
  const now = SHAPES.find((each) => each.type === active);
  const [last, setLast] = useState(RECTANGLE);
  if (now && now !== last) setLast(now);
  const [colouring, setColouring] = useState(false);
  const shapes = useActionMenu();
  const dark = appState.theme === THEME.DARK;
  const stroke = colourNow({ app, actionManager, appState }, "strokeColor");
  const pick = (tool: Tool) => app.setActiveTool({ type: tool.type } as { type: "selection" });
  const button = (tool: Tool) => (
    <button
      type="button"
      className="draw-tool"
      aria-label={tool.label}
      aria-pressed={active === tool.type || (tool === SELECT && active === "lasso")}
      onClick={() => pick(tool)}
    >
      <ToolIcon name={tool.glyph} />
    </button>
  );
  return (
    <WindowDock label="Tools">
      {button(SELECT)}
      {button(PEN)}
      <span className="draw-shape" {...shapes.target}>
        <button
          {...shapes.button}
          type="button"
          className="draw-tool"
          aria-label={last.label}
          aria-pressed={now !== undefined}
          onClick={(event) => (now ? shapes.button.onClick(event) : pick(last))}
        >
          <ToolIcon name={last.glyph} />
        </button>
        <ActionMenu
          menu={shapes}
          label="Shapes"
          name="Shapes"
          groups={[
            SHAPES.map((each) => ({
              kind: "choice" as const,
              label: each.label,
              checked: each.type === active,
              onSelect: () => pick(each),
            })),
          ]}
        />
      </span>
      {button(TEXT)}
      {button(ERASER)}
      <button
        type="button"
        className="draw-tool"
        aria-label="Colour"
        aria-haspopup="dialog"
        onClick={() => setColouring(true)}
      >
        <Swatch color={stroke} dark={dark} />
      </button>
      {colouring && (
        <Colours
          ui={{ app, actionManager, appState }}
          dark={dark}
          onClose={() => setColouring(false)}
        />
      )}
    </WindowDock>
  );
}

/** The colour what is selected has, else the one the next thing gets. */
function colourNow(
  { app, appState }: PhoneUI,
  property: "strokeColor" | "backgroundColor",
): string {
  const [first] = app.scene.getSelectedElements(appState);
  return (
    first?.[property] ??
    resolveColorTarget(appState as AppState, app.scene.getNonDeletedElements(), property)
      .currentValue
  );
}

const isClear = (color: string) => color === "transparent";

function Swatch({ color, dark }: { readonly color: string; readonly dark: boolean }): ReactNode {
  return (
    <span
      className="draw-swatch"
      data-clear={isClear(color) || undefined}
      style={isClear(color) ? undefined : { background: applyDarkModeFilter(color, dark) }}
    />
  );
}

const NAMES = ["Black", "Red", "Green", "Blue", "Yellow"];

/** The line's colour, the fill's and how thick it is: for what is selected, and what is next. */
function Colours({
  ui,
  dark,
  onClose,
}: {
  readonly ui: PhoneUI;
  readonly dark: boolean;
  readonly onClose: () => void;
}) {
  const { app, actionManager, appState } = ui;
  const things = app.scene.getNonDeletedElements();
  const row = (property: "strokeColor" | "backgroundColor") => {
    const target = resolveColorTarget(appState as AppState, things, property);
    const line = property === "strokeColor";
    const now = colourNow(ui, property);
    return (
      <fieldset className="draw-colours">
        <legend>{line ? "Line" : "Fill"}</legend>
        {target.topPicks.map((color, at) => (
          <button
            key={color}
            type="button"
            className="draw-tool"
            aria-label={isClear(color) ? "None" : (NAMES[at] ?? color)}
            aria-pressed={color === now}
            onClick={() =>
              actionManager.executeAction(
                line ? actionChangeStrokeColor : actionChangeBackgroundColor,
                "ui",
                { color },
              )
            }
          >
            <Swatch color={color} dark={dark} />
          </button>
        ))}
      </fieldset>
    );
  };
  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel aria-label="Colour" width="narrow" className="draw-colour-sheet">
        {row("strokeColor")}
        {row("backgroundColor")}
        <Segmented
          label="Thickness"
          value={appState.currentItemStrokeWidthKey}
          options={STROKE_WIDTH_KEYS.map((value) => ({ value, label: WIDTHS[value] }))}
          onChange={(value) => actionManager.executeAction(actionChangeStrokeWidth, "ui", value)}
        />
      </ModalPanel>
    </ModalBackdrop>
  );
}
