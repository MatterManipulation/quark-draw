// A board as compact text an agent acts on, and the words a thing is named
// by in a call's line. Pure: it reads the editor's things as they are stored.
import { DEFAULT_STICKY_NOTE_BG } from "@excalidraw/common";
import { hasBackground, hasStrokeColor } from "@excalidraw/element";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";
import { liveItemOf } from "../ui/live-items.js";
import { type Board, fillNameOf, inkNameOf, shortOf, thingOn } from "./making.js";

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

/** One thing's line: id, kind, text, a live item's kind and owner, place,
 * size, its colours, its turn, the frame holding it. */
export const thingLine = (element: ExcalidrawElement, board: Board) => {
  const text = textOf(element, board);
  const item = liveItemOf(element);
  const parts = [
    `${shortOf(board, element.id)} ${kindOf(element)}`,
    ...(text ? [quoted(text)] : []),
    ...(item ? [`(${item.kind} of ${item.quark.title})`] : []),
    `at ${round(element.x)},${round(element.y)}`,
    `size ${round(element.width)}x${round(element.height)}`,
    ...colorsOf(element),
    ...(element.angle ? [turnedOf(element.angle)] : []),
    ...(element.frameId ? [`in ${shortOf(board, element.frameId)}`] : []),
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
export const arrowLine = (arrow: ExcalidrawArrowElement, board: Board) => {
  const text = textOf(arrow, board);
  const parts = [
    `${shortOf(board, arrow.id)} arrow ${endOf(arrow, "start", board)} -> ${endOf(arrow, "end", board)}`,
    ...(text ? [quoted(text)] : []),
    ...colorsOf(arrow),
    ...(arrow.frameId ? [`in ${shortOf(board, arrow.frameId)}`] : []),
  ];
  return parts.join(" ");
};

export const lineOf = (element: ExcalidrawElement, board: Board) =>
  element.type === "arrow"
    ? arrowLine(element as ExcalidrawArrowElement, board)
    : thingLine(element, board);

/** The board as an agent reads it: its name, id and what is selected, then a
 * line per thing in the board's order, then a line per arrow. Past
 * `OUTLINE_BYTES` it stops at a whole line and says where to go on; `from`
 * goes on from that thing. Answers nothing for a `from` no longer there. */
export const outline = (
  board: Board,
  { id, title }: { readonly id: string; readonly title: string },
  selected: readonly string[],
  from?: string,
): string | undefined => {
  const lines = board.elements.filter((element) => !isLabel(element));
  const ordered = [
    ...lines.filter((element) => element.type !== "arrow"),
    ...lines.filter((element) => element.type === "arrow"),
  ];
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
  let bytes = Buffer.byteLength(out.join("\n"));
  for (let index = start; index < ordered.length; index++) {
    const element = ordered[index] as ExcalidrawElement;
    const line = lineOf(element, board);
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
