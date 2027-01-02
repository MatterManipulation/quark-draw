// A board as compact text an agent acts on, and the words a thing is named
// by in a call's line. Pure: it reads the editor's things as they are stored.
import { DEFAULT_STICKY_NOTE_BG } from "@excalidraw/common";
import { hasBackground, hasStrokeColor, isFrameLikeElement } from "@excalidraw/element";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";
import { liveItemOf } from "../ui/live-items.js";
import { type Board, fillNameOf, inkNameOf, SIZES, shortOf, thingOn } from "./making.js";

/** What an outline's page may hold: under Matter's 64 KB answer, with room
 * for the line saying how to go on. */
export const OUTLINE_BYTES = 60_000;
/** The most of one thing's text a line shows. */
export const LINE_TEXT_MOST = 2_000;

/** A thing's kind as agents name it. */
export const kindOf = (element: ExcalidrawElement) => {
  switch (element.type) {
    case "rectangle":
      return "box";
    case "stickynote":
      return "note";
    case "freedraw":
      return "pen";
    case "image":
      return "picture";
    case "magicframe":
      return "frame";
    case "embeddable":
    case "iframe":
      return "item";
    default:
      return element.type;
  }
};

/** A thing's own text: its label's, a text's, a frame's name, a live item's
 * title as Matter gave it. */
export const textOf = (element: ExcalidrawElement, board: Board): string | undefined => {
  if (element.type === "text") return (element as ExcalidrawTextElement).originalText;
  const item = liveItemOf(element);
  if (item) return item.title;
  if (element.type === "frame" || element.type === "magicframe")
    return (element as ExcalidrawFrameLikeElement).name ?? undefined;
  const bound = element.boundElements?.find(({ type }) => type === "text");
  const label = bound && board.byId.get(bound.id);
  return label?.type === "text" ? (label as ExcalidrawTextElement).originalText : undefined;
};

/** One of a kind, as a line names it: "a box", "an ellipse". */
export const anyOf = (kind: string) => `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;

/** How a call's line names a thing: by its text, else its kind. */
export const nameOf = (element: ExcalidrawElement, board: Board) =>
  textOf(element, board)?.trim() || anyOf(kindOf(element));

/** A label is drawn with its thing and said on its thing's line. */
const isLabel = (element: ExcalidrawElement) =>
  element.type === "text" && (element as ExcalidrawTextElement).containerId !== null;

const round = (value: number) => Math.round(value);
const quoted = (text: string) => {
  const cut = [...text];
  return cut.length > LINE_TEXT_MOST
    ? `${JSON.stringify(cut.slice(0, LINE_TEXT_MOST).join(""))}… (cut, ${cut.length} characters)`
    : JSON.stringify(text);
};

/** A thing's turn, in the radians `edit` takes and in degrees. */
const turnedOf = (angle: number) =>
  `turned ${Number(angle.toFixed(4))} rad (${round((angle * 180) / Math.PI)}°)`;

/** A thing's colours as `edit` takes them, where they aren't a new thing's:
 * its fill, then its ink. A line says its ink only, and a live item, which its
 * owner draws, neither. */
const colorsOf = (element: ExcalidrawElement) => {
  if (liveItemOf(element)) return [];
  const { type, backgroundColor, strokeColor } = element;
  const fill = hasBackground(type) && type !== "line" ? fillNameOf(backgroundColor) : null;
  const ink = hasStrokeColor(type) ? inkNameOf(strokeColor) : null;
  const plain =
    fill === "transparent" || (type === "stickynote" && fill === DEFAULT_STICKY_NOTE_BG);
  return [...(fill && !plain ? [fill] : []), ...(ink && ink !== "black" ? [`ink ${ink}`] : [])];
};

/** A box of the size a new one takes, as a line would say it. */
const isUsualBox = (element: ExcalidrawElement) =>
  kindOf(element) === "box" &&
  round(element.width) === SIZES.box.w &&
  round(element.height) === SIZES.box.h;

/** The frame a thing is listed under: none for a frame, or once it is gone. */
const holderOf = (element: ExcalidrawElement, board: Board) => {
  const frame = element.frameId ? board.byId.get(element.frameId) : undefined;
  return frame && isFrameLikeElement(frame) && !isFrameLikeElement(element) ? frame : undefined;
};

/** What a line ends with: the frame holding its thing, unless `listed` under it. */
const frameOf = (element: ExcalidrawElement, board: Board, listed: boolean) =>
  element.frameId && !(listed && holderOf(element, board))
    ? [`in ${shortOf(board, element.frameId)}`]
    : [];

/** One thing's line: id, kind, text, a live item's kind and owner, place,
 * size, its colours, its turn, the frame holding it. One `listed` in the
 * outline leaves out what the outline's head and order say. */
const thingLine = (element: ExcalidrawElement, board: Board, listed: boolean) => {
  const text = textOf(element, board);
  const item = liveItemOf(element);
  const parts = [
    `${shortOf(board, element.id)} ${kindOf(element)}`,
    ...(text ? [quoted(text)] : []),
    ...(item ? [`(${item.kind} of ${item.quark.title})`] : []),
    `at ${round(element.x)},${round(element.y)}`,
    ...(listed && isUsualBox(element)
      ? []
      : [`size ${round(element.width)}x${round(element.height)}`]),
    ...colorsOf(element),
    ...(element.angle ? [turnedOf(element.angle)] : []),
    ...frameOf(element, board, listed),
  ];
  return parts.join(" ");
};

/** An arrow's end: what it is bound to, or the point where it ends. */
const endOf = (arrow: ExcalidrawArrowElement, end: "start" | "end", board: Board) => {
  const binding = end === "start" ? arrow.startBinding : arrow.endBinding;
  if (binding) return shortOf(board, binding.elementId);
  const point = end === "start" ? arrow.points[0] : arrow.points[arrow.points.length - 1];
  return `(${round(arrow.x + (point?.[0] ?? 0))},${round(arrow.y + (point?.[1] ?? 0))})`;
};

/** One arrow's line: what it joins, its label, its ink, the frame holding it. */
const arrowLine = (arrow: ExcalidrawArrowElement, board: Board, listed: boolean) => {
  const text = textOf(arrow, board);
  const parts = [
    `${shortOf(board, arrow.id)} arrow ${endOf(arrow, "start", board)} -> ${endOf(arrow, "end", board)}`,
    ...(text ? [quoted(text)] : []),
    ...colorsOf(arrow),
    ...frameOf(arrow, board, listed),
  ];
  return parts.join(" ");
};

/** A thing's or an arrow's line; on its own, it says everything. */
export const lineOf = (element: ExcalidrawElement, board: Board, listed = false) =>
  element.type === "arrow"
    ? arrowLine(element as ExcalidrawArrowElement, board, listed)
    : thingLine(element, board, listed);

/** The outline's order: things in the board's order, then arrows, and what a
 * frame holds, in that order too, right after it. */
const orderedOf = (board: Board) => {
  const lines = board.elements.filter((element) => !isLabel(element));
  const apart = [
    ...lines.filter((element) => element.type !== "arrow"),
    ...lines.filter((element) => element.type === "arrow"),
  ];
  const under = new Map<string | undefined, ExcalidrawElement[]>();
  for (const element of apart) {
    const holder = holderOf(element, board)?.id;
    const held = under.get(holder);
    if (held) held.push(element);
    else under.set(holder, [element]);
  }
  return (under.get(undefined) ?? []).flatMap((element) => [
    element,
    ...(under.get(element.id) ?? []),
  ]);
};

/** The board as an agent reads it: its name, id, what is selected and what its
 * lines leave out, then a line per thing and arrow (`orderedOf`), a frame's
 * indented under it. Past `OUTLINE_BYTES` it stops at a whole line and says
 * where to go on; `from` goes on from that thing, after the line of the frame
 * it is under. Answers nothing for a `from` no longer there. */
export const outline = (
  board: Board,
  { id, title }: { readonly id: string; readonly title: string },
  selected: readonly string[],
  from?: string,
): string | undefined => {
  const ordered = orderedOf(board);
  const first = from === undefined ? ordered[0] : thingOn(board, from);
  const start = from === undefined ? 0 : ordered.findIndex(({ id }) => id === first?.id);
  if (start < 0) return undefined;
  const shown = selected.filter(
    (id) => board.byId.has(id) && !isLabel(board.byId.get(id) as ExcalidrawElement),
  );
  const name = `Board ${JSON.stringify(title)} (${id})`;
  const head = [
    `${name}: ${ordered.length} thing${ordered.length === 1 ? "" : "s"}.`,
    shown.length
      ? `Selected: ${shown.map((id) => shortOf(board, id)).join(" ")}`
      : "Nothing selected.",
  ];
  const out = from === undefined ? head : [`${name}, from ${shortOf(board, first?.id ?? from)}:`];
  const leftOut = [
    ...(ordered.some(isUsualBox) ? [`A box without a size is ${SIZES.box.w}x${SIZES.box.h}.`] : []),
    ...(ordered.some((element) => holderOf(element, board))
      ? ["What a frame holds is indented under it."]
      : []),
  ];
  if (leftOut.length) out.push(leftOut.join(" "));
  const holder = first && holderOf(first, board);
  if (holder) out.push(lineOf(holder, board, true));
  let bytes = Buffer.byteLength(out.join("\n"));
  for (let index = start; index < ordered.length; index++) {
    const element = ordered[index] as ExcalidrawElement;
    const line = `${holderOf(element, board) ? "  " : ""}${lineOf(element, board, true)}`;
    const size = Buffer.byteLength(line) + 1;
    if (bytes + size > OUTLINE_BYTES && index > start) {
      out.push(`More: read the outline again with from "${shortOf(board, element.id)}".`);
      break;
    }
    out.push(line);
    bytes += size;
  }
  return out.join("\n");
};
