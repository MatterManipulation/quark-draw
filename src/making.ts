// Agents' changes to a board, made by the editor's own code as the window
// makes a person's: the same constructors, labels, bindings and frames. Text
// is measured by the environment passed in (`measuring`), which knows only
// widths the page measured: a change that met a text not yet measured is
// made again once it is (`./tools.ts`). Nothing here reads or writes the store.
import {
  COLOR_PALETTE,
  colorToHex,
  DEFAULT_ELEMENT_BACKGROUND_COLOR_INDEX,
  DEFAULT_ELEMENT_STROKE_COLOR_INDEX,
  DEFAULT_STICKY_NOTE_SIZE,
  DEFAULT_ZOOM,
  isTransparent,
  normalizeInputColor,
  randomId,
  TEXT_ALIGN,
  VERTICAL_ALIGN,
} from "@excalidraw/common";
import {
  addElementsToFrame,
  bindBindingElement,
  canBecomePolygon,
  canRotateElement,
  DEFAULT_BOUND_TEXT_LABEL_POSITION,
  elementOverlapsWithFrame,
  elementsAreInFrameBounds,
  fixBindingsAfterDeletion,
  getBaseFontSizeUpdate,
  getBoundTextElement,
  getColorUpdate,
  getCommonBounds,
  getElementBounds,
  hasBackground,
  hasStrokeColor,
  isArrowElement,
  isBindableElement,
  isBoundToContainer,
  isFrameLikeElement,
  isFreeDrawElement,
  isIframeLikeElement,
  isImageElement,
  isLinearElement,
  isLineElement,
  isLiveEmbed,
  isStickyNoteElement,
  isTextBindableContainer,
  isTextElement,
  newArrowElement,
  newElement,
  newFrameElement,
  newStickyNoteElement,
  newTextElement,
  normalizeStickyNoteGeometry,
  normalizeStickyNoteStrokeColor,
  normalizeText,
  parseTokens,
  type RenderEnvironment,
  redrawTextBoundingBox,
  removeElementsFromFrame,
  resizeSingleElement,
  rotateElement,
  Scene,
  syncStickyNoteInk,
  toggleLinePolygonState,
  unbindBindingElement,
  updateBoundArrow,
  updateBoundElements,
} from "@excalidraw/element";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElement,
  ExcalidrawFrameLikeElement,
  ExcalidrawTextElement,
  NonDeleted,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import { type LocalPoint, normalizeRadians, pointFrom, type Radians } from "@excalidraw/math";
import type { GluonRef } from "@matter/sdk";
import * as Result from "effect/Result";
import * as LiveItems from "../ui/live-items.js";
import { tileFor } from "../ui/live-tile.js";
import { type Drawing, drawingOf, roundnessOf } from "./elements.js";
import type { At, Kind, NewArrow, NewItem, NewShape, OneChange, RawElement } from "./service.js";
import {
  COLORS,
  DoesNotTurn,
  ElementMalformed,
  LiveItemsFull,
  TakesNoColor,
  TakesNoText,
  ThingGone,
} from "./service.js";
import type { Read } from "./things.js";

type Element = ExcalidrawElement;
type Side = "right" | "left" | "above" | "below";
/** A text's size and alignment, as the editor's pickers set them. */
type Style = Pick<NewShape, "fontSize" | "textAlign">;
/** A live item to place, with Matter's reference to it (`Gluons.named`). */
export type Tile = Omit<NewItem, "item"> & { readonly item: GluonRef };
/** What `add` places: a thing the editor makes, or a live item's tile. */
export type Placing = NewShape | Tile;

/** Space between things the board places, and around what it looks for. */
const GAP = 60;
/** Sizes a thing takes without one given: a label wraps in it and grows it. */
export const SIZES: Record<Exclude<Kind, "text">, { w: number; h: number }> = {
  box: { w: 200, h: 80 },
  ellipse: { w: 220, h: 100 },
  diamond: { w: 240, h: 120 },
  note: { w: DEFAULT_STICKY_NOTE_SIZE, h: DEFAULT_STICKY_NOTE_SIZE },
  frame: { w: 480, h: 320 },
};
const TYPES = {
  box: "rectangle",
  ellipse: "ellipse",
  diamond: "diamond",
  note: "stickynote",
  text: "text",
  frame: "frame",
} as const;

/** A board as the tools read it: its things, deleted ones left out, in the
 * board's order; and the deleted ones apart, where a live item's old tile is. */
export interface Board {
  readonly elements: readonly OrderedExcalidrawElement[];
  readonly byId: Map<string, OrderedExcalidrawElement>;
  /** Its things' ids sorted, so those with the same start are neighbours. The
   * deleted ones' too: an id told before its thing went never comes to stand
   * for another. */
  readonly ids: readonly string[];
  readonly deleted: readonly OrderedExcalidrawElement[];
}

/** A board of `elements`, in that order, and what was `deleted` from it. */
const boardWith = (
  elements: readonly OrderedExcalidrawElement[],
  deleted: readonly OrderedExcalidrawElement[],
): Board => ({
  elements,
  byId: new Map(elements.map((element) => [element.id, element])),
  ids: [...new Set([...elements, ...deleted].map(({ id }) => id))].sort(),
  deleted,
});

/** The board from its stored texts: each the editor's JSON of one thing. */
export const boardOf = (texts: Readonly<Record<string, string>>): Board => {
  const all = Object.values(texts).map((text) => JSON.parse(text) as OrderedExcalidrawElement);
  return boardWith(
    all.filter((element) => !element.isDeleted).sort(byIndex),
    all.filter((element) => element.isDeleted),
  );
};

/** The board's order: by fractional index, then id, as the editor sorts a
 * board whose indices tie. */
const byIndex = (a: OrderedExcalidrawElement, b: OrderedExcalidrawElement) => {
  const left = a.index ?? "";
  const right = b.index ?? "";
  if (left !== right) return left < right ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** The fewest characters of an id's start that stand for it. */
const START_LEAST = 4;

/** Where `start` is, or would go, among the board's sorted ids. */
const placeOf = ({ ids }: Board, start: string) => {
  let low = 0;
  let high = ids.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((ids[middle] as string) < start) low = middle + 1;
    else high = middle;
  }
  return low;
};

/** How many characters two ids start with alike. */
const alike = (a: string, b = "") => {
  let count = 0;
  while (count < a.length && a[count] === b[count]) count++;
  return count;
};

/** An id as agents are told it: its shortest start that no other id has or had
 * on the board, or all of it where another goes on from it. */
export const shortOf = (board: Board, id: string) => {
  const at = placeOf(board, id);
  if (board.ids[at] !== id) return id;
  const shared = Math.max(alike(id, board.ids[at - 1]), alike(id, board.ids[at + 1]));
  return id.slice(0, Math.max(START_LEAST, shared + 1));
};

/** The thing an agent's id names: a whole id, or a start of only one. A label
 * stands for the thing it labels. */
export const thingOn = (board: Board, given: string): Element | undefined => {
  const at = placeOf(board, given);
  const [first, next] = [board.ids[at], board.ids[at + 1]];
  const only = given.length >= START_LEAST && first?.startsWith(given) && !next?.startsWith(given);
  const found = board.byId.get(only ? (first as string) : given);
  return found && isBoundToContainer(found) ? board.byId.get(found.containerId) : found;
};

/** A font string's size and family: "20px Excalifont, …" is 20 and "Excalifont, …". */
const fontOf = (font: string) => ({
  size: Number.parseFloat(font),
  family: font.slice(font.indexOf("px ") + 3),
});

/** The text measured for each font, by the page. A round that meets a text
 * not yet measured adds it to `missing`, with its words and letters, and goes
 * on with the sum of their measures (at any size of its family, scaled): so
 * the next round wraps every line and fits every note almost exactly as the
 * page will, and asks the page for exactly those lines at once, rather than
 * one wrap further each round. */
export const measuring = (
  known: ReadonlyMap<string, ReadonlyMap<string, number>>,
  missing: Map<string, Set<string>>,
): RenderEnvironment => {
  const ask = (font: string, text: string) => {
    if (known.get(font)?.has(text)) return;
    const each = missing.get(font) ?? new Set<string>();
    each.add(text);
    missing.set(font, each);
  };
  /** `text`'s measure in `font`'s family at any size, scaled to its size. */
  const scaled = (text: string, font: string) => {
    const { size, family } = fontOf(font);
    for (const [other, widths] of known) {
      const width = widths.get(text);
      const at = fontOf(other);
      if (width !== undefined && at.family === family && at.size > 0)
        return (width * size) / at.size;
    }
    return undefined;
  };
  return {
    // The backend has no canvas: anything that would draw or measure on one
    // instead of through `textMetrics` is a bug, and says so.
    createCanvas: () => {
      throw new Error("Draw's backend has no canvas: text is measured through the page");
    },
    createImage: () => {
      throw new Error("Draw's backend has no images");
    },
    textMetrics: {
      getLineWidth: (text, font) => {
        const width = known.get(font)?.get(text);
        if (width !== undefined) return width;
        ask(font, text);
        let sum = 0;
        for (const token of parseTokens(text)) {
          ask(font, token);
          let measure = scaled(token, font);
          if (measure === undefined) {
            measure = 0;
            for (const char of token) {
              ask(font, char);
              measure += scaled(char, font) ?? fontOf(font).size * 0.6;
            }
          }
          sum += measure;
        }
        return sum;
      },
    },
  };
};

/** What a change wrote: every thing it made or changed, and the version of
 * each thing it was made from as read, which the commit checks is still
 * stored: what it changed, what that hangs on (a label's thing, a thing's
 * label, an arrow's ends, a frame), and what its placing was made by. */
export interface Change<A> {
  /** The board as it is with the change. */
  readonly after: Board;
  readonly things: readonly ExcalidrawElement[];
  readonly read: Read;
  readonly answer: A;
}

/** The board as a scene the editor's code changes in place: a copy, so the
 * board read stays as it was. */
const sceneOf = (board: Board) => {
  const copies = board.elements.map((element) => structuredClone(element));
  return new Scene(copies, { skipValidation: true });
};

/** What changed in `scene` since `board` was read; `looked` is what else
 * the change was made by (`Looked`). */
const changeOf = <A>(
  board: Board,
  scene: Scene,
  answer: A,
  looked: ReadonlySet<string> = new Set(),
): Change<A> => {
  const read = new Map<string, { version: number; nonce: number }>();
  const things: ExcalidrawElement[] = [];
  const note = (id: string | null | undefined) => {
    const before = id ? board.byId.get(id) : undefined;
    if (before) read.set(before.id, { version: before.version, nonce: before.versionNonce });
  };
  for (const element of scene.getElementsIncludingDeleted()) {
    const before = board.byId.get(element.id);
    if (before && before.version === element.version) continue;
    things.push(element);
    for (const each of [element, ...(before ? [before] : [])]) {
      note(each.id);
      note(each.frameId);
      if (isBoundToContainer(each)) note(each.containerId);
      for (const bound of each.boundElements ?? []) note(bound.id);
      if (isArrowElement(each)) {
        note(each.startBinding?.elementId);
        note(each.endBinding?.elementId);
      }
    }
  }
  for (const id of looked) note(id);
  // Not the scene's list of things not deleted: it is kept from when the
  // scene was made, and still holds what the change deleted.
  const all = scene.getElementsIncludingDeleted() as readonly OrderedExcalidrawElement[];
  const after = boardWith(
    all.filter((element) => !element.isDeleted),
    [...board.deleted, ...all.filter((element) => element.isDeleted)],
  );
  return { after, things, read, answer };
};

/** The things on the board a change's placement was made by, though it
 * changed none of them: what a thing was set beside, what it kept clear of,
 * the frames it was fitted to. The commit checks each is still as read, so a
 * placement made on a board that moved meanwhile is refused, not misplaced. */
type Looked = Set<string>;

/** A thing's box, unrotated. */
interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
const boxOf = (element: ExcalidrawElement): Box => ({
  x: element.x,
  y: element.y,
  w: element.width,
  h: element.height,
});
const overlaps = (a: Box, b: Box, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** What a placed thing may have to stay clear of. A frame holds things, so
 * only another frame, or what goes to free space, stays clear of one. */
interface Obstacle extends Box {
  readonly frame: boolean;
}
/** The obstacles among `elements`: not labels or arrows, which go around them. */
const obstacles = (
  elements: readonly Element[],
  apart: ReadonlySet<string>,
  looked: Looked,
): Obstacle[] =>
  elements
    .filter(
      (element) =>
        !apart.has(element.id) && !isBoundToContainer(element) && !isLinearElement(element),
    )
    .map((element) => {
      looked.add(element.id);
      return { ...boxOf(element), frame: isFrameLikeElement(element) };
    });

/** What `thing` stays clear of beside another: a frame only if it is one. */
const clearBeside = (thing: Element, all: readonly Obstacle[]) =>
  isFrameLikeElement(thing) ? all : all.filter(({ frame }) => !frame);

/** Where `size` goes on `side` of `of`: beside it, centred on it, then on
 * along that side to the first place clear of everything else. */
const beside = (of: Box, side: Side, size: { w: number; h: number }, clear: readonly Box[]) => {
  const across = side === "right" || side === "left";
  let at: Box = {
    x: across
      ? side === "right"
        ? of.x + of.w + GAP
        : of.x - GAP - size.w
      : of.x + (of.w - size.w) / 2,
    y: across
      ? of.y + (of.h - size.h) / 2
      : side === "below"
        ? of.y + of.h + GAP
        : of.y - GAP - size.h,
    ...size,
  };
  // Each step goes past one box for good.
  for (let step = 0; step < clear.length; step++) {
    const hit = clear.find((box) => overlaps(at, box, GAP / 2));
    if (!hit) break;
    at = {
      ...at,
      x: side === "right" ? hit.x + hit.w + GAP : side === "left" ? hit.x - GAP - at.w : at.x,
      y: side === "below" ? hit.y + hit.h + GAP : side === "above" ? hit.y - GAP - at.h : at.y,
    };
  }
  return at;
};

/** A place in free space: right of everything on the board, level with its
 * top, so things the board places go on in a row. */
const freeSpot = (clear: readonly Box[]) =>
  clear.length === 0
    ? { x: 0, y: 0 }
    : {
        x: Math.max(...clear.map((box) => box.x + box.w)) + GAP,
        y: Math.min(...clear.map((box) => box.y)),
      };

/** The editor's colour for a name of its palette, in the shade it gives a
 * fill or an ink, or any other colour as the editor's picker takes it. */
const paletteColor = (color: string, shade: number) => {
  const palette = COLOR_PALETTE as Record<string, string | readonly string[]>;
  const named = Object.hasOwn(palette, color) ? palette[color] : undefined;
  if (typeof named === "string") return named;
  if (named) return named[shade] as string;
  return normalizeInputColor(color) ?? color;
};
const fillOf = (color: string) => paletteColor(color, DEFAULT_ELEMENT_BACKGROUND_COLOR_INDEX);
const inkOf = (color: string) => paletteColor(color, DEFAULT_ELEMENT_STROKE_COLOR_INDEX);

/** A stored colour as agents are told it: the palette's name `shadeOf` gives
 * it for, else its hex; nothing for what is no colour. */
const colorNames = (shadeOf: (name: string) => string) => {
  const names = new Map(COLORS.map((name) => [colorToHex(shadeOf(name)), name]));
  return (color: string) => {
    const hex = colorToHex(color);
    return names.get(hex) ?? hex;
  };
};
export const fillNameOf = colorNames(fillOf);
export const inkNameOf = colorNames(inkOf);

/** A label on `container`, as the editor binds one: centred unless aligned
 * otherwise, in its ink. The caller puts it into the scene. */
const label = (
  container: Element,
  text: string,
  scene: Scene,
  env: RenderEnvironment,
  style: Style = {},
) => {
  const arrow = isArrowElement(container);
  const made = newTextElement({
    x: container.x,
    y: container.y,
    text,
    fontSize: style.fontSize,
    textAlign: style.textAlign ?? TEXT_ALIGN.CENTER,
    verticalAlign: VERTICAL_ALIGN.MIDDLE,
    containerId: container.id,
    strokeColor: isStickyNoteElement(container)
      ? normalizeStickyNoteStrokeColor(container.strokeColor)
      : container.strokeColor,
    labelPosition: arrow ? DEFAULT_BOUND_TEXT_LABEL_POSITION : null,
    renderEnvironment: env,
  });
  bindLabel(container, made, scene);
  // An arrow's label is measured along it, once it is placed.
  if (!arrow) redrawTextBoundingBox(made, container, scene, env);
  return made;
};

/** `text` bound into `container` as its label, both listing the other. */
const bindLabel = (container: Element, text: Element, scene: Scene) => {
  scene.mutateElement(text as ExcalidrawTextElement, {
    containerId: container.id,
    // A shape's label turns with it; an arrow's stays level.
    angle: (isArrowElement(container) ? 0 : container.angle) as Radians,
  });
  scene.mutateElement(container, {
    boundElements: [...(container.boundElements ?? []), { type: "text", id: text.id }],
  });
};

/** A new thing, then its label if it has one. The caller puts them into the
 * scene: each insertion goes over the whole board, so a call's things go in
 * together. */
type Made<T extends Element = Element> = [thing: T, ...label: Element[]];

/** A new thing at the origin, with its label, as the editor makes one. */
const make = (spec: NewShape, scene: Scene, env: RenderEnvironment): Made => {
  const type = TYPES[spec.kind];
  const size = spec.size ?? (spec.kind === "text" ? undefined : SIZES[spec.kind]);
  if (spec.kind === "text") {
    const text = newTextElement({
      x: 0,
      y: 0,
      text: spec.text ?? "",
      fontSize: spec.fontSize,
      textAlign: spec.textAlign,
      ...(spec.color ? { strokeColor: inkOf(spec.color) } : {}),
      renderEnvironment: env,
    });
    // A width given wraps it, as a person's text resized narrower: the
    // editor's constructor takes its width from its words.
    if (spec.size) {
      scene.mutateElement(text, { width: spec.size.w, autoResize: false });
      redrawTextBoundingBox(text, null, scene, env);
    }
    return [text];
  }
  if (spec.kind === "frame") {
    const frame = newFrameElement({
      x: 0,
      y: 0,
      width: size?.w ?? 0,
      height: size?.h ?? 0,
      ...(spec.text ? { name: spec.text } : {}),
    });
    return [frame];
  }
  const colors = spec.color ? { backgroundColor: fillOf(spec.color) } : {};
  const thing =
    spec.kind === "note"
      ? normalizeStickyNoteGeometry(
          newStickyNoteElement({
            type: "stickynote",
            x: 0,
            y: 0,
            width: size?.w ?? 0,
            height: size?.h ?? 0,
            baseHeight: size?.h ?? 0,
            roundness: roundnessOf(type),
            ...colors,
          }),
        )
      : newElement({
          type: type as "rectangle" | "ellipse" | "diamond",
          x: 0,
          y: 0,
          width: size?.w ?? 0,
          height: size?.h ?? 0,
          roundness: roundnessOf(type),
          ...colors,
        });
  return spec.text ? [thing, label(thing, spec.text, scene, env, spec)] : [thing];
};

/** `spec`'s tile by the window's rule (`ui/live-items.ts`): the one the board
 * shows already (`there`: it stays where it is), or a new one at the origin
 * made as the window makes it (`tileFor`), in the tile the item had when it
 * was on the board before, so no undo brings back a second; none past the
 * board's cap. `fresh` is what this call made, not in the scene yet. */
const tileOf = (
  spec: Tile,
  scene: Scene,
  fresh: readonly Element[],
  board: Board,
): Result.Result<{ tile: Element; there: boolean }, LiveItemsFull> => {
  const things = [...scene.getElementsIncludingDeleted(), ...fresh, ...board.deleted];
  const room = LiveItems.roomFor(things, spec.item);
  if (room.kind === "full") return Result.fail(new LiveItemsFull());
  if (room.kind === "there")
    return Result.succeed({
      tile: things.find(({ id }) => id === room.id) as Element,
      there: true,
    });
  const size = spec.size ? { width: spec.size.w, height: spec.size.h } : LiveItems.TILE;
  const before = board.deleted.find(({ id }) => id === room.back);
  const tile = tileFor(spec.item, { x: 0, y: 0, ...size }, before) as Element;
  return Result.succeed({ tile, there: false });
};

/** Where `thing`'s x and y go to put it at `at`: its top left, or with
 * `center` the middle of where it is drawn, as it is measured now. */
const cornerOf = (scene: Scene, thing: Element, at: At) => {
  if (!at.center) return at;
  const [x1, y1, x2, y2] = getElementBounds(thing, scene.getNonDeletedElementsMap());
  return { x: thing.x + at.x - (x1 + x2) / 2, y: thing.y + at.y - (y1 + y2) / 2 };
};

/** Moves `thing` by `dx`, `dy` with its label, and a frame's things with it. */
const shift = (scene: Scene, thing: Element, dx: number, dy: number) => {
  if (dx === 0 && dy === 0) return [];
  const map = scene.getNonDeletedElementsMap();
  const moving = new Set<Element>([thing]);
  if (isFrameLikeElement(thing))
    for (const element of scene.getNonDeletedElements())
      if (element.frameId === thing.id) moving.add(element);
  for (const each of [...moving]) {
    const text = getBoundTextElement(each, map);
    if (text) moving.add(text);
  }
  for (const each of moving) scene.mutateElement(each, { x: each.x + dx, y: each.y + dy });
  return [...moving];
};

/** Each thing in the frame that wholly holds it, out of one it no longer
 * touches, as the editor keeps a frame's things while a person drags. */
const reframe = (scene: Scene, things: readonly Element[], looked: Looked) => {
  // Joining a frame reorders the whole board, so what joins goes in together.
  const joining = new Map<ExcalidrawFrameLikeElement, Element[]>();
  const join = () => {
    if (joining.size === 0) return;
    let elements = scene.getElementsIncludingDeleted();
    for (const [frame, held] of joining) elements = addElementsToFrame(elements, held, frame);
    scene.replaceAllElements(elements);
    joining.clear();
  };
  for (const thing of things) {
    if (isFrameLikeElement(thing) || isBoundToContainer(thing) || thing.isDeleted) continue;
    looked.add(thing.id);
    const map = scene.getNonDeletedElementsMap();
    const frames = scene.getNonDeletedFramesLikes();
    for (const frame of frames) looked.add(frame.id);
    const current = frames.find((frame) => frame.id === thing.frameId);
    if (current && elementOverlapsWithFrame(thing, current, map)) continue;
    if (thing.frameId) {
      // What joins goes above the frame's highest thing, which may be this one.
      join();
      removeElementsFromFrame([thing], map);
    }
    const holding = frames.findLast((frame) => elementsAreInFrameBounds([thing], frame, map));
    if (!holding) continue;
    const held = joining.get(holding);
    if (held) held.push(thing);
    else joining.set(holding, [thing]);
  }
  join();
};

/** The arrows bound to the moved or resized things follow them. */
const follow = (scene: Scene, moved: readonly Element[], env: RenderEnvironment) => {
  for (const thing of moved)
    if (isBindableElement(thing))
      updateBoundElements(thing as NonDeleted<ExcalidrawElement>, scene, {
        simultaneouslyUpdated: moved as NonDeleted<ExcalidrawElement>[],
        renderEnvironment: env,
      });
};

/** The thing in `scene` that a `ref` of this call (`made`) or an id on the
 * board stands for: a label stands for the thing it labels, as `add` answers
 * a label's id too. */
const lookup = (
  board: Board,
  scene: Scene,
  ref: string,
  made: ReadonlyMap<string, Element> = new Map(),
) => {
  const map = scene.getNonDeletedElementsMap();
  const found = made.get(ref) ?? map.get(thingOn(board, ref)?.id ?? ref);
  const thing = found && isBoundToContainer(found) ? map.get(found.containerId) : found;
  return thing ? Result.succeed(thing as Element) : Result.fail(new ThingGone({ thing: ref }));
};

/** An arrow from one thing to another, with its label, to be bound to them
 * once it is in the scene (`joinEnds`). */
const arrowBetween = (
  scene: Scene,
  from: Element,
  to: Element,
  { text, fontSize }: Pick<NewArrow, "text" | "fontSize">,
  env: RenderEnvironment,
): Made<NonDeleted<ExcalidrawArrowElement>> => {
  const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  const end = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
  const arrow = newArrowElement({
    type: "arrow",
    x: start.x,
    y: start.y,
    width: end.x - start.x,
    height: end.y - start.y,
    points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(end.x - start.x, end.y - start.y)],
    endArrowhead: "arrow",
    roundness: roundnessOf("arrow"),
  }) as NonDeleted<ExcalidrawArrowElement>;
  return text ? [arrow, label(arrow, text, scene, env, { fontSize })] : [arrow];
};

/** Why an arrow, named by `where`, can't end at `thing`. */
const doesNotBind = (where: string, thing: Element) =>
  new ElementMalformed({
    problem: `${where}: an arrow doesn't bind to ${thing.type === "arrow" ? "an" : "a"} ${thing.type}. End one beside it instead, as an element with no binding there.`,
  });

/** `arrow` bound at both ends, as a person draws one between two things. */
const joinEnds = (
  scene: Scene,
  arrow: NonDeleted<ExcalidrawArrowElement>,
  from: Element,
  to: Element,
  env: RenderEnvironment,
) => {
  for (const [end, thing] of [
    ["start", from],
    ["end", to],
  ] as const)
    if (isBindableElement(thing))
      bindBindingElement(
        arrow,
        thing as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        end,
        scene,
        DEFAULT_ZOOM,
      );
  // Places its ends on what it joins, and measures its label along it.
  updateBoundArrow(arrow, scene, scene.getNonDeletedElementsMap(), env, false);
};

/** `add`: the agent's raw elements where they say, the things placed, then
 * what the raw elements are bound to, then the arrows; answers each new id
 * by its ref, the arrows' ids and the raw elements' ids in order. */
export const adding = (
  board: Board,
  input: {
    readonly things?: readonly Placing[] | undefined;
    readonly arrows?: readonly NewArrow[] | undefined;
    readonly elements?: readonly RawElement[] | undefined;
  },
  env: RenderEnvironment,
): Result.Result<
  Change<{ made: Record<string, string>; arrows: string[]; elements: string[] }>,
  ThingGone | ElementMalformed | LiveItemsFull
> => {
  const specs = input.things ?? [];
  const scene = sceneOf(board);
  const made = new Map<string, Element>();
  const placed = new Set<string>();
  const looked: Looked = new Set();
  const find = (ref: string) => lookup(board, scene, ref, made);
  // Each raw element checked and completed by the editor's code first.
  const drawings: { drawing: Drawing; where: string }[] = [];
  for (const [index, raw] of (input.elements ?? []).entries()) {
    const where = `Element ${index + 1}${typeof raw.ref === "string" ? ` ("${raw.ref}")` : ""}`;
    const drawing = drawingOf(raw);
    if (typeof drawing === "string")
      return Result.fail(new ElementMalformed({ problem: `${where}: ${drawing}.` }));
    const { ref } = drawing;
    if (
      ref !== undefined &&
      (specs.some((spec) => spec.ref === ref) || drawings.some((each) => each.drawing.ref === ref))
    )
      return Result.fail(new ElementMalformed({ problem: `${where}: "ref" is used twice.` }));
    drawings.push({ drawing, where });
  }
  const refs = [
    ...specs.map(({ ref }) => ref),
    ...drawings.flatMap(({ drawing: { ref } }) => (ref === undefined ? [] : [ref])),
  ];
  const known = (name: string) => refs.includes(name) || thingOn(board, name) !== undefined;
  // Everything named must be there before anything is made.
  for (const spec of specs)
    if (spec.near && !known(spec.near.of))
      return Result.fail(new ThingGone({ thing: spec.near.of }));
  for (const arrow of input.arrows ?? [])
    for (const end of [arrow.from, arrow.to])
      if (!known(end)) return Result.fail(new ThingGone({ thing: end }));
  for (const { drawing } of drawings)
    for (const name of [drawing.container, drawing.start, drawing.end])
      if (name !== undefined && !known(name)) return Result.fail(new ThingGone({ thing: name }));
  // What this call makes, in order, put into the scene in one go.
  const fresh: Element[] = [];
  for (const spec of specs) {
    if (!("item" in spec)) {
      const each = make(spec, scene, env);
      fresh.push(...each);
      made.set(spec.ref, each[0]);
      continue;
    }
    const held = tileOf(spec, scene, fresh, board);
    if (Result.isFailure(held)) return Result.fail(held.failure);
    made.set(spec.ref, held.success.tile);
    if (held.success.there) placed.add(spec.ref);
    else fresh.push(held.success.tile);
  }
  // Raw elements go where they say, so the things placed keep clear of them.
  // A group's name stands for a new group of this call's.
  const groups = new Map<string, string>();
  const drawn: Element[] = [];
  for (const { drawing } of drawings) {
    const groupIds = drawing.groups.map((name) => {
      const id = groups.get(name) ?? randomId();
      groups.set(name, id);
      return id;
    });
    const element = { ...drawing.element, groupIds } as Element;
    drawn.push(element);
    fresh.push(element);
    // A text of its own is measured where it was put; a label waits for its thing.
    if (isTextElement(element) && drawing.container === undefined)
      redrawTextBoundingBox(element, null, scene, env);
    if (drawing.ref !== undefined) {
      made.set(drawing.ref, element);
      placed.add(drawing.ref);
    }
  }
  scene.insertElementsAtIndex(fresh, null);
  // Placed in the order given, each after the thing it is `near`; things
  // that name each other in a circle go to free space. A tile already there
  // stays where it is.
  const pending = specs.filter(({ ref }) => !placed.has(ref));
  // What isn't placed yet waits at the origin, in nobody's way, as do
  // labels not yet in their things.
  const waiting = new Set([
    ...pending.map(({ ref }) => made.get(ref)?.id ?? ""),
    ...drawings.flatMap(({ drawing }) =>
      drawing.container === undefined ? [] : [drawing.element.id],
    ),
  ]);
  // What was on the board stays put meanwhile; read only if a place needs it.
  const still = pending.every(({ at }) => at)
    ? []
    : obstacles(scene.getNonDeletedElements(), new Set(fresh.map(({ id }) => id)), looked);
  while (pending.length) {
    const ready = pending.findIndex(
      ({ near }) => !near || !made.has(near.of) || placed.has(near.of),
    );
    const spec = pending.splice(Math.max(ready, 0), 1)[0] as Placing;
    const thing = made.get(spec.ref) as Element;
    const near = ready < 0 ? undefined : spec.near;
    const of = near && Result.getOrUndefined(find(near.of));
    const clear = () => [...still, ...obstacles(fresh, waiting, looked)];
    const size = { w: thing.width, h: thing.height };
    if (!spec.at && of) looked.add(of.id);
    const at = spec.at
      ? cornerOf(scene, thing, spec.at)
      : near && of
        ? beside(boxOf(of), near.side, size, clearBeside(thing, clear()))
        : freeSpot(clear());
    shift(scene, thing, at.x - thing.x, at.y - thing.y);
    placed.add(spec.ref);
    waiting.delete(thing.id);
  }
  // What the raw elements are bound to, once everything is in place: labels
  // into shapes, then arrows joined, then arrows' labels.
  const bound = drawings.map(({ drawing, where }, index) => ({
    drawing,
    where,
    element: drawn[index] as Element,
  }));
  const intoArrow = ({ drawing }: (typeof bound)[number]) => {
    const container = drawing.container && find(drawing.container);
    return !!container && Result.isSuccess(container) && isArrowElement(container.success);
  };
  for (const each of bound.filter((each) => !intoArrow(each))) {
    const done = drawText(each, find, scene, env);
    if (Result.isFailure(done)) return Result.fail(done.failure);
  }
  for (const { drawing, where, element } of bound)
    for (const [end, to] of [
      ["start", drawing.start],
      ["end", drawing.end],
    ] as const) {
      if (to === undefined) continue;
      const found = find(to);
      if (Result.isFailure(found)) return Result.fail(found.failure);
      const thing = found.success;
      looked.add(thing.id);
      if (!isBindableElement(thing)) return Result.fail(doesNotBind(where, thing));
      bindBindingElement(
        element as NonDeleted<ExcalidrawArrowElement>,
        thing as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        end,
        scene,
        DEFAULT_ZOOM,
      );
      updateBoundArrow(
        element as NonDeleted<ExcalidrawArrowElement>,
        scene,
        scene.getNonDeletedElementsMap(),
        env,
        false,
      );
    }
  for (const each of bound.filter(intoArrow)) {
    const done = drawText(each, find, scene, env);
    if (Result.isFailure(done)) return Result.fail(done.failure);
  }
  const joined: { line: ReturnType<typeof arrowBetween>; from: Element; to: Element }[] = [];
  for (const [index, arrow] of (input.arrows ?? []).entries()) {
    const from = find(arrow.from);
    if (Result.isFailure(from)) return Result.fail(from.failure);
    const to = find(arrow.to);
    if (Result.isFailure(to)) return Result.fail(to.failure);
    for (const end of [from.success, to.success])
      if (!isBindableElement(end))
        return Result.fail(
          doesNotBind(`Arrow ${index + 1} ("${arrow.from}" to "${arrow.to}")`, end),
        );
    joined.push({
      line: arrowBetween(scene, from.success, to.success, arrow, env),
      from: from.success,
      to: to.success,
    });
  }
  scene.insertElementsAtIndex(
    joined.flatMap(({ line }) => line),
    null,
  );
  for (const { line, from, to } of joined) joinEnds(scene, line[0], from, to, env);
  const arrows = joined.map(({ line }) => line[0]);
  // Once everything is in place, whatever the order it was given in, each
  // frame holds what lies wholly in it, as one a person draws around things
  // and a thing a person draws inside one.
  const things = [...new Set([...made.values(), ...drawn, ...arrows])];
  const frames = things.filter(isFrameLikeElement);
  const roots = scene.getNonDeletedElements().filter((element) => !element.frameId);
  reframe(scene, frames.length ? roots : things, looked);
  return Result.succeed(
    changeOf(
      board,
      scene,
      {
        made: Object.fromEntries(refs.map((ref) => [ref, made.get(ref)?.id as string])),
        arrows: arrows.map(({ id }) => id),
        elements: drawn.map(({ id }) => id),
      },
      looked,
    ),
  );
};

/** A raw label bound into the thing it labels and measured in the board's
 * font, as a person's label is: centred, in its thing's ink, unless it says
 * otherwise. */
const drawText = (
  { drawing, where, element }: { drawing: Drawing; where: string; element: Element },
  find: (ref: string) => Result.Result<Element, ThingGone>,
  scene: Scene,
  env: RenderEnvironment,
): Result.Result<void, ThingGone | ElementMalformed> => {
  if (!isTextElement(element) || drawing.container === undefined) return Result.void;
  const found = find(drawing.container);
  if (Result.isFailure(found)) return Result.fail(found.failure);
  const container = found.success;
  const malformed = (problem: string) =>
    Result.fail(new ElementMalformed({ problem: `${where}: ${problem}.` }));
  if (!isTextBindableContainer(container))
    return malformed(`a ${container.type} holds no label: put the text beside it`);
  if (getBoundTextElement(container, scene.getNonDeletedElementsMap()))
    return malformed(`its ${container.type} already has a label: edit that instead`);
  const { given } = drawing;
  const sticky = isStickyNoteElement(container);
  scene.mutateElement(element, {
    ...(given.has("textAlign") ? {} : { textAlign: TEXT_ALIGN.CENTER }),
    ...(given.has("verticalAlign") ? {} : { verticalAlign: VERTICAL_ALIGN.MIDDLE }),
    ...(given.has("strokeColor")
      ? {}
      : {
          strokeColor: sticky
            ? normalizeStickyNoteStrokeColor(container.strokeColor)
            : container.strokeColor,
        }),
    ...(isArrowElement(container) && !given.has("labelPosition")
      ? { labelPosition: DEFAULT_BOUND_TEXT_LABEL_POSITION }
      : {}),
  } as Partial<ExcalidrawTextElement>);
  const before = new Map([[container.id, { ...container }]]);
  bindLabel(container, element, scene);
  // A note and its label share one ink, as the editor keeps them.
  if (sticky)
    for (const [index, synced] of syncStickyNoteInk([container, element], before).entries()) {
      const original = index === 0 ? container : element;
      if (synced.strokeColor !== original.strokeColor)
        scene.mutateElement(original, { strokeColor: synced.strokeColor });
    }
  redrawTextBoundingBox(element, container, scene, env);
  // A shape grown to hold it moves its arrows.
  if (!isArrowElement(container)) follow(scene, [container], env);
  return Result.void;
};

/** A thing recoloured as the editor's stroke and background pickers do: a
 * stroke colours its label too, a note keeps its own rules for both, and a
 * line given a fill closes into a shape where it can. */
const recolour = (
  scene: Scene,
  thing: Element,
  input: { readonly stroke?: string | undefined; readonly fill?: string | undefined },
): Result.Result<void, TakesNoColor> => {
  // A live item's owner draws it: its tile takes no colour.
  const live = isLiveEmbed(thing);
  if (input.fill !== undefined && (live || !hasBackground(thing.type)))
    return Result.fail(new TakesNoColor({ thing: thing.id, part: "fill" }));
  if (input.stroke !== undefined && (live || !hasStrokeColor(thing.type)))
    return Result.fail(new TakesNoColor({ thing: thing.id, part: "stroke" }));
  const map = scene.getNonDeletedElementsMap();
  if (input.fill !== undefined) {
    const color = fillOf(input.fill);
    const closing =
      isLineElement(thing) && !isTransparent(color) && canBecomePolygon(thing.points)
        ? toggleLinePolygonState(thing, true)
        : null;
    scene.mutateElement(
      thing,
      closing
        ? { backgroundColor: color, ...closing }
        : getColorUpdate(thing, "backgroundColor", color, map),
    );
  }
  if (input.stroke !== undefined) {
    const color = inkOf(input.stroke);
    const text = getBoundTextElement(thing, map);
    for (const each of text ? [thing, text] : [thing])
      scene.mutateElement(each, getColorUpdate(each, "strokeColor", color, map));
  }
  return Result.void;
};

/** A thing's words sized or aligned as the editor's pickers do: a label
 * re-wraps and its shape re-fits, a note fits its words under the new size,
 * a text on its own keeps its aligned side and its middle as it resizes, and
 * the arrows bound to them follow. */
const restyle = (
  scene: Scene,
  thing: Element,
  style: Style,
  env: RenderEnvironment,
): Result.Result<void, TakesNoText> => {
  const map = scene.getNonDeletedElementsMap();
  const container = isTextElement(thing) ? null : thing;
  const text = container
    ? !isFrameLikeElement(container) && getBoundTextElement(container, map)
    : (thing as ExcalidrawTextElement);
  if (!text || text.isDeleted) return Result.fail(new TakesNoText({ thing: thing.id }));
  const was = { ...text };
  scene.mutateElement(text, {
    ...(style.fontSize === undefined ? {} : getBaseFontSizeUpdate(text, style.fontSize, map)),
    ...(style.textAlign === undefined ? {} : { textAlign: style.textAlign }),
  });
  redrawTextBoundingBox(text, container, scene, env);
  if (style.fontSize !== undefined && !container && text.autoResize)
    scene.mutateElement(text, {
      x:
        was.textAlign === TEXT_ALIGN.LEFT
          ? was.x
          : was.x + (was.width - text.width) / (was.textAlign === TEXT_ALIGN.CENTER ? 2 : 1),
      y: was.y + (was.height - text.height) / 2,
    });
  if (container && isArrowElement(container))
    updateBoundArrow(
      container as NonDeleted<ExcalidrawArrowElement>,
      scene,
      scene.getNonDeletedElementsMap(),
      env,
      false,
    );
  else follow(scene, [container ?? text], env);
  return Result.void;
};

/** `edit`: each change made in the order given on one copy of the board, so a
 * later one sees what an earlier one did: a thing's colour, words and their
 * style, then its size, place and turn. The first that can't be made refuses
 * them all. Answers each change's thing, by its id. */
export const changing = (
  board: Board,
  changes: readonly OneChange[],
  env: RenderEnvironment,
): Result.Result<Change<string[]>, ThingGone | TakesNoText | TakesNoColor | DoesNotTurn> => {
  const scene = sceneOf(board);
  const looked: Looked = new Set();
  const changed: string[] = [];
  for (const change of changes) {
    const found = lookup(board, scene, change.thing);
    if (Result.isFailure(found)) return Result.fail(found.failure);
    const thing = found.success;
    const edited = editing(scene, thing, change, env);
    if (Result.isFailure(edited)) return Result.fail(edited.failure);
    const moved = moving(board, scene, thing, change, looked, env);
    if (Result.isFailure(moved)) return Result.fail(moved.failure);
    changed.push(thing.id);
  }
  return Result.succeed(changeOf(board, scene, changed, looked));
};

/** The thing's text replaced, measured and wrapped as typed; its shape grows
 * to fit and its arrows follow. An empty text takes a label off, and takes a
 * text away, as the editor does. A size or alignment given sets its words',
 * and a colour given recolours it. */
const editing = (
  scene: Scene,
  thing: Element,
  input: OneChange,
  env: RenderEnvironment,
): Result.Result<void, TakesNoText | TakesNoColor> => {
  const coloured = recolour(scene, thing, input);
  if (Result.isFailure(coloured)) return coloured;
  if (input.text !== undefined) {
    const written = write(scene, thing, input.text, env);
    if (Result.isFailure(written)) return written;
  }
  return input.fontSize === undefined && input.textAlign === undefined
    ? Result.void
    : restyle(scene, thing, input, env);
};

/** Takes what was just deleted out of the scene's lists of things not
 * deleted, which are made only when its things are replaced. */
const settle = (scene: Scene) =>
  scene.replaceAllElements(scene.getElementsIncludingDeleted(), { skipValidation: true });

/** `thing`'s words replaced by `words`, as `edit` takes them. */
const write = (
  scene: Scene,
  thing: Element,
  words: string,
  env: RenderEnvironment,
): Result.Result<void, TakesNoText> => {
  const text = normalizeText(words);
  if (isFrameLikeElement(thing)) scene.mutateElement(thing, { name: words.trim() || null });
  else if (isTextElement(thing)) {
    if (!text.trim()) {
      scene.mutateElement(thing, { isDeleted: true });
      // What was bound to it lets go, as when a person empties a text.
      fixBindingsAfterDeletion(
        scene.getElementsIncludingDeleted().filter((element) => !element.isDeleted),
        [thing],
      );
      settle(scene);
    } else {
      scene.mutateElement(thing, { text, originalText: text });
      redrawTextBoundingBox(thing, null, scene, env);
      // Its arrows follow its new box, as they do a text a person types in.
      follow(scene, [thing], env);
    }
  } else if (
    isFreeDrawElement(thing) ||
    isImageElement(thing) ||
    (isLinearElement(thing) && !isArrowElement(thing)) ||
    isIframeLikeElement(thing)
  )
    return Result.fail(new TakesNoText({ thing: thing.id }));
  else {
    const map = scene.getNonDeletedElementsMap();
    const old = getBoundTextElement(thing, map);
    if (!text.trim()) {
      if (old) {
        scene.mutateElement(old as ExcalidrawElement, { isDeleted: true });
        scene.mutateElement(thing, {
          boundElements: (thing.boundElements ?? []).filter(({ id }) => id !== old.id),
        });
        settle(scene);
      }
    } else if (old) {
      scene.mutateElement(old, { text, originalText: text });
      redrawTextBoundingBox(old, thing, scene, env);
    } else scene.insertElement(label(thing, text, scene, env));
    if (isArrowElement(thing))
      updateBoundArrow(
        thing as NonDeleted<ExcalidrawArrowElement>,
        scene,
        scene.getNonDeletedElementsMap(),
        env,
        false,
      );
    else follow(scene, [thing], env);
  }
  return Result.void;
};

/** The thing resized, placed at `at` or beside another, then turned to
 * `angle`; its label, a frame's things and the arrows bound to them follow,
 * and it joins the frame that wholly holds it. An arrow moved, resized or
 * turned on its own lets go of what it joined, as one a person drags,
 * resizes or turns. */
const moving = (
  board: Board,
  scene: Scene,
  thing: Element,
  input: OneChange,
  looked: Looked,
  env: RenderEnvironment,
): Result.Result<void, ThingGone | DoesNotTurn> => {
  if (!input.at && !input.near && !input.size && input.angle === undefined) return Result.void;
  // Its words were taken away by the same change.
  if (thing.isDeleted) return Result.fail(new ThingGone({ thing: thing.id }));
  if (input.angle !== undefined && !canRotateElement(thing))
    return Result.fail(new DoesNotTurn({ thing: thing.id }));
  const of = input.near ? lookup(board, scene, input.near.of) : undefined;
  if (of && Result.isFailure(of)) return Result.fail(of.failure);
  const map = () => scene.getNonDeletedElementsMap();
  const moved = new Set<Element>([thing]);
  if (input.size) {
    const { w, h } = input.size;
    if (isTextElement(thing)) {
      scene.mutateElement(thing, { width: w, autoResize: false });
      redrawTextBoundingBox(thing, null, scene, env);
    } else if (isLinearElement(thing) || isFreeDrawElement(thing)) {
      // Resized by the editor's own resize, from its top left: its points
      // scaled, and a bound arrow letting go of what it joined, as one a
      // person resizes on its own.
      resizeSingleElement(
        w,
        h,
        thing as NonDeleted<ExcalidrawElement>,
        structuredClone(thing) as NonDeleted<ExcalidrawElement>,
        map(),
        scene,
        "se",
        { renderEnvironment: env },
      );
    } else {
      scene.mutateElement(thing, {
        width: w,
        height: h,
        ...(isStickyNoteElement(thing) ? { baseHeight: h } : {}),
      });
      const text = getBoundTextElement(thing, map());
      if (text) redrawTextBoundingBox(text, thing, scene, env);
      else if (isStickyNoteElement(thing))
        scene.mutateElement(thing, normalizeStickyNoteGeometry(thing));
    }
  }
  if (input.at || (of && Result.isSuccess(of) && of.success.id !== thing.id)) {
    const held = new Set(
      scene
        .getNonDeletedElements()
        .filter((element) => element.id === thing.id || element.frameId === thing.id)
        .map(({ id }) => id),
    );
    if (!input.at && of && Result.isSuccess(of)) looked.add(of.success.id);
    const at = input.at
      ? cornerOf(scene, thing, input.at)
      : beside(
          boxOf((of as Result.Success<Element, never>).success),
          (input.near as { side: Side }).side,
          { w: thing.width, h: thing.height },
          clearBeside(thing, obstacles(scene.getNonDeletedElements(), held, looked)),
        );
    for (const each of shift(scene, thing, at.x - thing.x, at.y - thing.y)) moved.add(each);
    if (isArrowElement(thing))
      for (const end of ["start", "end"] as const) unbindBindingElement(thing, end, scene);
  }
  // Turned around its centre by the editor's own turn, as by its handle.
  if (input.angle !== undefined)
    rotateElement(
      thing as NonDeleted<ExcalidrawElement>,
      scene,
      normalizeRadians(input.angle as Radians),
    );
  follow(scene, [...moved], env);
  if (isFrameLikeElement(thing)) {
    // A resized frame holds what it now wholly covers, and lets go of what
    // it no longer touches.
    if (input.size)
      reframe(
        scene,
        scene
          .getNonDeletedElements()
          .filter((element) => !element.frameId || element.frameId === thing.id),
        looked,
      );
  } else reframe(scene, [thing], looked);
  return Result.void;
};

/** What removing `ids` takes: the things, what removed frames hold, every
 * label of them, and the arrows attached to any of them. */
export interface Erasure {
  named: Element[];
  held: Element[];
  arrows: Element[];
  all: Set<string>;
}
export const erasure = (
  board: Board,
  ids: readonly string[],
): Result.Result<Erasure, ThingGone> => {
  const named: Element[] = [];
  for (const id of ids) {
    const thing = thingOn(board, id);
    if (!thing) return Result.fail(new ThingGone({ thing: id }));
    if (!named.includes(thing)) named.push(thing);
  }
  const all = new Set(named.map(({ id }) => id));
  const held: Element[] = [];
  for (const element of board.elements)
    if (
      element.frameId &&
      all.has(element.frameId) &&
      !all.has(element.id) &&
      !isBoundToContainer(element)
    ) {
      held.push(element);
      all.add(element.id);
    }
  const arrows: Element[] = [];
  for (const element of board.elements)
    if (
      isArrowElement(element) &&
      !all.has(element.id) &&
      [element.startBinding, element.endBinding].some(
        (binding) => binding && all.has(binding.elementId),
      )
    )
      arrows.push(element);
  for (const arrow of arrows) all.add(arrow.id);
  for (const element of board.elements)
    if (isBoundToContainer(element) && all.has(element.containerId)) all.add(element.id);
  return Result.succeed({ named, held, arrows, all });
};

/** `erase`: what `erasure` takes, removed and kept as removed; what stays
 * no longer lists the removed arrows as bound to it. Answers what it took. */
export const erasing = (
  board: Board,
  ids: readonly string[],
): Result.Result<Change<Erasure>, ThingGone> => {
  const taken = erasure(board, ids);
  if (Result.isFailure(taken)) return Result.fail(taken.failure);
  const { all } = taken.success;
  const scene = sceneOf(board);
  for (const element of scene.getNonDeletedElements())
    if (all.has(element.id)) scene.mutateElement(element as ExcalidrawElement, { isDeleted: true });
  for (const element of scene.getNonDeletedElements())
    if (element.boundElements?.some(({ id }) => all.has(id)))
      scene.mutateElement(element, {
        boundElements: element.boundElements.filter(({ id }) => !all.has(id)),
      });
  // An arrow kept but bound to something removed lets go of it.
  for (const element of scene.getNonDeletedElements())
    if (isArrowElement(element))
      for (const end of ["start", "end"] as const) {
        const binding = end === "start" ? element.startBinding : element.endBinding;
        if (binding && all.has(binding.elementId))
          scene.mutateElement(
            element,
            end === "start" ? { startBinding: null } : { endBinding: null },
          );
      }
  return Result.succeed(changeOf(board, scene, taken.success));
};

/** The board's region around `ids` (with their labels), or around everything
 * on it; none for an empty board. */
export const regionOf = (
  board: Board,
  ids: readonly string[] | undefined,
): Result.Result<{ x: number; y: number; w: number; h: number } | undefined, ThingGone> => {
  let around: ExcalidrawElement[] = [...board.elements];
  if (ids) {
    around = [];
    for (const id of ids) {
      const found = thingOn(board, id);
      if (!found) return Result.fail(new ThingGone({ thing: id }));
      around.push(found);
      const text = getBoundTextElement(found, board.byId);
      if (text) around.push(text);
    }
  }
  if (around.length === 0) return Result.succeed(undefined);
  const [x1, y1, x2, y2] = getCommonBounds(around, board.byId);
  return Result.succeed({ x: x1, y: y1, w: Math.max(x2 - x1, 1), h: Math.max(y2 - y1, 1) });
};

/** The things to draw for a region: each whose bounds meet it, with labels. */
export const inRegion = (board: Board, region: { x: number; y: number; w: number; h: number }) => {
  const meets = new Set<string>();
  for (const element of board.elements) {
    const [x1, y1, x2, y2] = getElementBounds(element, board.byId);
    if (x1 <= region.x + region.w && x2 >= region.x && y1 <= region.y + region.h && y2 >= region.y)
      meets.add(element.id);
  }
  for (const element of board.elements)
    if (isBoundToContainer(element) && meets.has(element.containerId)) meets.add(element.id);
  return board.elements.filter(({ id }) => meets.has(id));
};
