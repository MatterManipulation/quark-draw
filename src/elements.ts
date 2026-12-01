// The editor's own element JSON an agent writes (`add`'s `elements`), checked
// and completed by the editor's code, never trusted as given. The editor's
// constructor for its type makes the thing a person would start from, which
// says what fields the type has and what each holds; the fields given go on
// it, and the editor's restore completes and normalises it as it does a board
// it loads. The board decides its id, version and order. What it refers to
// (a label's thing, an arrow's ends, a group) is handed back to be resolved
// and bound by `./making.ts`. Nothing here reads or writes the store.
import {
  FONT_FAMILY,
  getSizeFromPoints,
  normalizeInputColor,
  ROUNDNESS,
  randomInteger,
  TEXT_ALIGN,
  VERTICAL_ALIGN,
} from "@excalidraw/common";
import {
  isInvisiblySmallElement,
  isUsingAdaptiveRadius,
  isUsingProportionalRadius,
  newArrowElement,
  newElement,
  newFrameElement,
  newFreeDrawElement,
  newLinearElement,
  newStickyNoteElement,
  newTextElement,
  normalizeText,
  type RenderEnvironment,
} from "@excalidraw/element";
import {
  ARROWHEADS,
  type ExcalidrawElement,
  FILL_STYLES,
  STROKE_STYLES,
} from "@excalidraw/element/types";
import { restoreElement } from "@excalidraw/excalidraw/data/restore";
import { isFiniteNumber, isValidPoint, type LocalPoint } from "@excalidraw/math";
import * as Schema from "effect/Schema";
import { anyOf } from "./outline.js";
// The farthest from the origin and the largest a thing may be, as for `add`'s own things.
import { COORDINATE, type RawElement, Ref, SIZE_MOST, TEXT_MOST } from "./service.js";

const isRef = Schema.is(Ref);

/** The editor's types an agent may write. Pictures come with their files,
 * live items by their owner, and magic frames are gone from the editor. */
const DRAWN = [
  "rectangle",
  "ellipse",
  "diamond",
  "stickynote",
  "text",
  "line",
  "arrow",
  "freedraw",
  "frame",
] as const;
type Drawn = (typeof DRAWN)[number];

/** Fields the board decides, so an element's own are left out: who it is and
 * which copy, its place in the board's order, and what it is bound to or held
 * by, which follow from the refs and from where it lies. */
const DECIDED = new Set([
  "id",
  "version",
  "versionNonce",
  "seed",
  "index",
  "isDeleted",
  "updated",
  "created",
  "boundElements",
  "frameId",
  "customData",
]);
/** Fields naming other things, resolved by the caller. */
const NAMING = new Set(["ref", "containerId", "startBinding", "endBinding", "groupIds"]);

/** The backend measures no text while it makes the editor's starting thing;
 * a text's real measure is taken once it is on the board. */
const UNMEASURED: RenderEnvironment = {
  createCanvas: () => {
    throw new Error("Draw's backend has no canvas");
  },
  createImage: () => {
    throw new Error("Draw's backend has no images");
  },
  textMetrics: { getLineWidth: () => 0 },
};

/** The roundness the editor gives a person's new thing of this type, with
 * its round corners chosen, as they are by default. */
export const roundnessOf = (type: string) =>
  isUsingAdaptiveRadius(type)
    ? { type: ROUNDNESS.ADAPTIVE_RADIUS }
    : isUsingProportionalRadius(type)
      ? { type: ROUNDNESS.PROPORTIONAL_RADIUS }
      : null;

/** The thing a person would start from, of this type, at the origin. */
const startOf = (type: Drawn): ExcalidrawElement => {
  const at = { x: 0, y: 0, roundness: roundnessOf(type) };
  switch (type) {
    case "text":
      return newTextElement({ ...at, text: "", renderEnvironment: UNMEASURED });
    case "stickynote":
      return newStickyNoteElement({ ...at, type });
    case "line":
      return newLinearElement({ ...at, type });
    case "arrow":
      return newArrowElement({ ...at, type, endArrowhead: "arrow" });
    case "freedraw":
      return newFreeDrawElement({ ...at, type, simulatePressure: true });
    case "frame":
      return newFrameElement(at);
    default:
      return newElement({ ...at, type });
  }
};

/** What a given field must hold, or what is wrong with its value. */
type Check = (value: unknown) => string | undefined;

const isNumber = (value: unknown): value is number => isFiniteNumber(value);
const number: Check = (value) => (isNumber(value) ? undefined : "must be a number");
const size: Check = (value) =>
  isNumber(value) && value > 0 ? undefined : "must be a number above 0";
const text: Check = (value) => (typeof value === "string" ? undefined : "must be a string");
const yesNo: Check = (value) => (typeof value === "boolean" ? undefined : "must be true or false");
const orNull =
  (check: Check, words: string): Check =>
  (value) =>
    value === null || check(value) === undefined ? undefined : `must be ${words} or null`;
const oneOf =
  (values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value) ? undefined : `must be one of ${values.map(String).join(", ")}`;
const between =
  (low: number, high: number): Check =>
  (value) =>
    isNumber(value) && value >= low && value <= high
      ? undefined
      : `must be a number from ${low} to ${high}`;
/** A field the editor's restore makes hold what its type does, whatever is given. */
const restored: Check = () => undefined;
const ROUNDNESSES = Object.values(ROUNDNESS);
const roundness: Check = (value) => {
  const round = value as { type?: unknown; value?: unknown } | null;
  return round === null ||
    (typeof round === "object" &&
      !Array.isArray(round) &&
      Object.keys(round).every((key) => key === "type" || key === "value") &&
      ROUNDNESSES.includes(round.type as never) &&
      (round.value === undefined || isNumber(round.value)))
    ? undefined
    : `must be null or {"type": ${ROUNDNESSES.join(" or ")}}`;
};
const points: Check = (value) =>
  Array.isArray(value) && value.every((point) => isValidPoint(point))
    ? undefined
    : `must be [x, y] pairs of numbers`;
const ARROWHEAD = orNull(oneOf(ARROWHEADS), `one of ${ARROWHEADS.join(", ")}`);

/** Every field an agent may give, each with what it must hold: the editor's
 * types (`editor/element/src/types.ts`), its styles by the editor's own lists
 * of them. A field a type has and this doesn't name is the board's to set. */
const FIELDS: Readonly<Record<string, Check>> = {
  x: number,
  y: number,
  width: number,
  height: number,
  angle: number,
  strokeColor: text,
  backgroundColor: text,
  fillStyle: oneOf(FILL_STYLES),
  strokeWidth: number,
  strokeStyle: oneOf(STROKE_STYLES),
  roundness,
  roughness: number,
  opacity: between(0, 100),
  link: orNull(text, "a string"),
  locked: yesNo,
  // a text's
  fontSize: size,
  fontFamily: oneOf(Object.values(FONT_FAMILY)),
  text,
  textAlign: oneOf(Object.values(TEXT_ALIGN)),
  verticalAlign: oneOf(Object.values(VERTICAL_ALIGN)),
  autoResize: yesNo,
  lineHeight: size,
  labelPosition: restored,
  baseFontSize: restored,
  // a line's, an arrow's, a pen stroke's
  points,
  startArrowhead: ARROWHEAD,
  endArrowhead: ARROWHEAD,
  polygon: yesNo,
  elbowed: yesNo,
  pressures: restored,
  simulatePressure: yesNo,
  strokeOptions: restored,
  // a frame's, a note's
  name: orNull(text, "a string"),
  baseHeight: size,
};

/** Fields given and not kept: a text's words as typed follow from `text`,
 * so its cap holds for both. */
const IGNORED = new Set(["originalText"]);

/** One raw element as the editor completed it, and what it names. */
export interface Drawing {
  readonly element: ExcalidrawElement;
  readonly ref: string | undefined;
  readonly container: string | undefined;
  /** What each end of an arrow is bound to, by ref or id. */
  readonly start: string | undefined;
  readonly end: string | undefined;
  readonly groups: readonly string[];
  /** The fields given, so what the agent set is kept over a label's defaults. */
  readonly given: ReadonlySet<string>;
}

/** The ref or id the binding at `key` names, or what is wrong with it. Where
 * the end lies, and how it holds, the board's binding works out. */
const bindingOf = (raw: RawElement, key: "startBinding" | "endBinding") => {
  const value = raw[key];
  if (value === undefined || value === null) return undefined;
  const to = typeof value === "object" ? (value as { elementId?: unknown }).elementId : undefined;
  return typeof to === "string" && to ? { to } : `"${key}" must be {"elementId": a ref or id}`;
};

/** `raw` as the editor makes and restores it, or one plain line saying what
 * is wrong with it. Its own id is not kept: the editor's starting thing
 * brings a new one, with a new thing's version. */
export const drawingOf = (raw: RawElement): Drawing | string => {
  const type = raw.type;
  if (typeof type !== "string" || !(DRAWN as readonly string[]).includes(type))
    return `"type" must be one of ${DRAWN.join(", ")}`;
  const ref = raw.ref;
  if (ref !== undefined && !isRef(ref)) return `"ref" must be a name of up to 32 ASCII characters`;
  const start = startOf(type as Drawn);
  const given = new Set<string>();
  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (DECIDED.has(key) || NAMING.has(key) || IGNORED.has(key) || key === "type") continue;
    const check = Object.hasOwn(FIELDS, key) ? FIELDS[key] : undefined;
    if (!check || !Object.hasOwn(start, key)) return `${anyOf(type)} has no field "${key}"`;
    const problem = check(value);
    if (problem) return `"${key}" ${problem}`;
    given.add(key);
    fields[key] = value;
  }
  // Colours the editor draws with.
  for (const key of ["strokeColor", "backgroundColor"] as const) {
    const color = fields[key];
    if (typeof color !== "string") continue;
    const normal = normalizeInputColor(color);
    if (normal === null) return `"${key}" ${JSON.stringify(color)} is not a colour`;
    fields[key] = normal;
  }
  // Points, checked above: each an [x, y] pair, where it starts at 0, 0 by
  // its x and y.
  const drawnPoints = fields.points as readonly unknown[] | undefined;
  if (drawnPoints && type !== "freedraw" && drawnPoints.length < 2)
    return `${anyOf(type)} needs 2 points or more`;
  const startBinding = bindingOf(raw, "startBinding");
  const endBinding = bindingOf(raw, "endBinding");
  if (typeof startBinding === "string") return startBinding;
  if (typeof endBinding === "string") return endBinding;
  if ((startBinding || endBinding) && type !== "arrow")
    return `only an arrow binds to things, not ${anyOf(type)}`;
  const container = raw.containerId;
  if (container !== undefined && container !== null && typeof container !== "string")
    return `"containerId" must be a ref or id`;
  if (container && type !== "text") return `only a text goes in a container`;
  const listed = raw.groupIds;
  if (
    listed !== undefined &&
    listed !== null &&
    (!Array.isArray(listed) || !listed.every((group) => typeof group === "string"))
  )
    return `"groupIds" must be a list of names`;
  // Each group once: a group's name is its own.
  const groups = [...new Set((listed as string[] | null | undefined) ?? [])];

  const made: Record<string, unknown> = { ...start, ...fields };
  if (type === "text") {
    // Its words as the editor takes typed ones; its height and line height
    // follow from its font, measured once placed.
    if (typeof made.text === "string") made.text = normalizeText(made.text);
    made.originalText = made.text;
    made.height = 0;
    if (!given.has("lineHeight")) delete made.lineHeight;
  }
  if (type === "stickynote" && !given.has("baseHeight")) delete made.baseHeight;
  if (type === "freedraw" && Array.isArray(made.points))
    Object.assign(made, getSizeFromPoints(made.points as LocalPoint[]));
  made.seed = randomInteger();
  made.versionNonce = randomInteger();
  let element: ExcalidrawElement | null;
  try {
    element = restoreElement(made as never, new Map(), null);
  } catch {
    element = null;
  }
  if (!element) return "the editor can't read it";
  if (element.isDeleted) return "it is larger than the editor draws";
  if (Math.abs(element.x) > COORDINATE || Math.abs(element.y) > COORDINATE)
    return "it is too far from the board's origin";
  if (element.width > SIZE_MOST || element.height > SIZE_MOST) return "it is too large";
  if (element.type === "text") {
    if (!element.text.trim()) return `a text needs words in "text"`;
    if ([...element.text].length > TEXT_MOST) return `a text holds ${TEXT_MOST} characters at most`;
  } else if (isInvisiblySmallElement(element)) return "it is too small to see";
  return {
    element,
    ref: ref as string | undefined,
    container: container || undefined,
    start: startBinding?.to,
    end: endBinding?.to,
    groups,
    given,
  };
};
