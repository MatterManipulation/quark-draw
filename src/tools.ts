// What agents read and draw on a board with. A change is made in the backend
// by the editor's own code (`./making.ts`), with its text measured by Matter's
// page (`./page.ts`), and written through the board's one door (`./scenes.ts`),
// which refuses it when what it read changed meanwhile.

import type { ExcalidrawElement } from "@excalidraw/element/types";
import {
  Call,
  callLine,
  type Describers,
  Gluons,
  type Handlers,
  type State,
} from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import type { boardsOf, GluonChanges } from "./boards.js";
import {
  adding,
  type Board,
  boardOf,
  type Change,
  changing,
  type Erasure,
  erasing,
  erasure,
  inRegion,
  measuring,
  type Placing,
  regionOf,
  shortOf,
  thingOn,
} from "./making.js";
import { lineOf, nameOf, OUTLINE_BYTES, outline } from "./outline.js";
import type { PageAsks } from "./page.js";
import type { openScenes, Writer } from "./scenes.js";
import {
  BoardNotOpen,
  type NewArrow,
  type NewThing,
  OneBoardNeeded,
  type OneChange,
  type RawElement,
  THING_MAX,
  ThingGone,
  type Things,
  ThingTooLarge,
} from "./service.js";
import type { Store } from "./store.js";
import { readThing, type Thing } from "./things.js";

/** The things a change made as the store keeps them, or nothing when one is
 * past what a stored thing holds. */
const storedOf = (made: readonly ExcalidrawElement[]): Thing[] | undefined => {
  const things: Thing[] = [];
  for (const element of made) {
    const text = JSON.stringify(element);
    // Its code points, as a stored thing's cap counts them; never more than its length.
    if (text.length > THING_MAX && [...text].length > THING_MAX) return undefined;
    const thing = readThing(text);
    if (!thing) throw new Error(`The editor made a thing Draw can't read: ${element.id}`);
    things.push(thing);
  }
  return things;
};

/** The most times a change asks the page to measure its text. The first ask
 * measures the words and letters it meets, the second the lines they wrap
 * into, and a third the few a font's kerning moved; a change still meeting a
 * line not measured whole after it is made with that line's words' measures
 * summed, a fraction of a pixel from the page's. */
const ASKS = 3;
/** The picture's longer side at most, in pixels. An agent pays by the pixel
 * and reads the board's words at their own size, so only a small region is
 * enlarged: until it is `LOOK_SMALL` long, or `LOOK_ZOOM` times its size. */
const LOOK_PIXELS = 1600;
const LOOK_SMALL = 800;
const LOOK_ZOOM = 2;
/** Room around the things looked at. */
const LOOK_MARGIN = 40;

export const thingsOf = (
  store: Store,
  boards: ReturnType<typeof boardsOf>,
  { open }: ReturnType<typeof openScenes>,
  write: Writer,
  page: PageAsks,
) => {
  /** The board's id, name and things as stored now: what a handler and a
   * describer both read. */
  const read = (board: string) =>
    Effect.gen(function* () {
      const { id, title } = yield* boards.named(board);
      return { id, title, board: boardOf(yield* Effect.sync(() => store.texts(id))) };
    });

  /** What `add` draws on: a board as `read`, or an empty one not made yet,
   * which has no id. */
  const drawnOn = (board: string | undefined, title: string | undefined) =>
    Effect.gen(function* () {
      if (board !== undefined && title === undefined) return yield* read(board);
      if (board !== undefined || title === undefined) return yield* new OneBoardNeeded();
      return { id: undefined, title: title.trim(), board: boardOf({}) };
    });

  /** The change made with its text measured by the page: a round that met a
   * text not yet measured asks for it, then makes the change again. */
  const measured = <A, E>(change: (env: ReturnType<typeof measuring>) => Result.Result<A, E>) =>
    Effect.gen(function* () {
      const known = new Map<string, Map<string, number>>();
      for (let asks = 0; ; asks++) {
        const missing = new Map<string, Set<string>>();
        const made = change(measuring(known, missing));
        if (Result.isFailure(made)) return yield* Effect.fail(made.failure);
        if (missing.size === 0 || asks === ASKS) return made.success;
        const widths = yield* page.measure(
          [...missing].map(([font, texts]) => ({ font, texts: [...texts] })),
        );
        for (const [font, each] of widths) {
          const into = known.get(font) ?? new Map<string, number>();
          for (const [text, width] of each) into.set(text, width);
          known.set(font, into);
        }
      }
    });

  /** The change through the board's one door, refused whole if anything it
   * read changed since, or if a thing it made is past what one stored thing
   * holds (the board's cap is the door's). */
  const commit = <A>(board: string, change: Change<A>) =>
    Effect.gen(function* () {
      const things = storedOf(change.things);
      if (!things) return yield* new ThingTooLarge();
      if (things.length) yield* write(board, things, change.read);
      return change.answer;
    });

  /** Attaches a picture of the board, or of the region around `ids`, to the
   * call's answer; answers what it shows. */
  const pictured = (title: string, things: Board, ids?: readonly string[]) =>
    Effect.gen(function* () {
      const found = regionOf(things, ids);
      if (Result.isFailure(found)) return yield* found.failure;
      if (!found.success) return `${title} is empty.`;
      const { x, y, w, h } = found.success;
      const region = {
        x: x - LOOK_MARGIN,
        y: y - LOOK_MARGIN,
        w: w + LOOK_MARGIN * 2,
        h: h + LOOK_MARGIN * 2,
      };
      const long = Math.max(region.w, region.h);
      const scale = Math.min(LOOK_ZOOM, Math.max(LOOK_SMALL / long, 1), LOOK_PIXELS / long);
      const drawn = inRegion(things, region).map((element) => JSON.stringify(element));
      const png = yield* page.draw(drawn, region, scale);
      yield* Call.attach({ image: png, mimeType: "image/png" });
      const at = `${Math.round(region.x)},${Math.round(region.y)} to ${Math.round(region.x + region.w)},${Math.round(region.y + region.h)}`;
      const small = scale < 0.5 ? " Name things to look closer." : "";
      return `${title}, ${at}, drawn at ${Math.round(scale * 100)}%.${small}`;
    });

  /** What a change already written did, pictured: the region around `ids`,
   * what the call made or named. The change stands whether or not the page
   * draws it, so this never fails: it says why there is no picture. */
  const changePictured = (title: string, after: Board, ids: readonly string[]) => {
    const left = ids.filter((id) => after.byId.has(id));
    if (!left.length) return Effect.succeed("No picture: nothing of it is left on the board.");
    const none = Effect.succeed(
      "The change is made, but Matter's window drew no picture of it. Don't repeat it: `matter_draw_look` can try again.",
    );
    return pictured(title, after, left).pipe(
      Effect.catch(() => none),
      Effect.catchDefect((defect) =>
        Effect.andThen(Effect.logError("A change's picture failed", defect), none),
      ),
    );
  };

  const handlers = {
    outline: Effect.fn(function* ({ board, from }) {
      const { id, title, board: things } = yield* read(board);
      const scene = open.get(id);
      const selected = scene ? (yield* scene.state.get).selected : [];
      const text = outline(things, { id, title }, selected, from);
      if (text === undefined) return yield* new ThingGone({ thing: from ?? "" });
      return text;
    }),
    look: Effect.fn(function* ({ board, things: ids }) {
      const { title, board: things } = yield* read(board);
      return yield* pictured(title, things, ids);
    }),
    show: Effect.fn(function* ({ board, things: ids }) {
      const { id: on, title, board: things } = yield* read(board);
      const named: string[] = [];
      for (const id of ids ?? []) {
        const thing = thingOn(things, id);
        if (!thing) return yield* new ThingGone({ thing: id });
        named.push(thing.id);
      }
      const scene = open.get(on);
      if (!scene) return yield* new BoardNotOpen();
      yield* scene.state.change((draft) => {
        draft.shown = { things: named, asks: draft.shown.asks + 1 };
      });
      return ids
        ? `The window of ${title} went to ${counted(ids.length, THINGS)}.`
        : `The window of ${title} shows all of it.`;
    }),
    add: Effect.fn(function* ({ board, title, things, arrows, elements, look }) {
      // Each live item named first, as Matter stamps it and its owner
      // describes it now; its failure is Matter's, passed on as it is.
      const placing: Placing[] = [];
      for (const thing of things ?? [])
        placing.push("item" in thing ? { ...thing, item: yield* Gluons.named(thing.item) } : thing);
      const on = yield* drawnOn(board, title);
      const change = yield* measured((env) =>
        adding(on.board, { things: placing, arrows, elements }, env),
      );
      const short = (id: string) => shortOf(change.after, id);
      const told = ({ made, arrows, elements }: typeof change.answer) => ({
        made: Object.fromEntries(Object.entries(made).map(([ref, id]) => [ref, short(id)])),
        arrows: arrows.map(short),
        elements: elements.map(short),
      });
      const { made, arrows: joined, elements: drawn } = change.answer;
      const ids = [...Object.values(made), ...joined, ...drawn];
      const withPicture = <A extends object>(answer: A) =>
        look
          ? Effect.map(changePictured(on.title, change.after, ids), (picture) => ({
              ...answer,
              picture,
            }))
          : Effect.succeed(answer);
      if (on.id !== undefined) return yield* withPicture(told(yield* commit(on.id, change)));
      // The board and what is drawn on it, or neither.
      if (!storedOf(change.things)) return yield* new ThingTooLarge();
      const answer = yield* Effect.uninterruptible(
        Effect.gen(function* () {
          const made = yield* boards.handlers.create({ title: on.title });
          const answer = yield* Effect.onError(commit(made.id, change), () =>
            Effect.ignore(boards.deleted(made.id, made.title), { log: true }),
          );
          return { board: made.id, ...told(answer) };
        }),
      );
      return yield* withPicture(answer);
    }),
    edit: Effect.fn(function* ({ board, changes, look }) {
      const { id, title, board: before } = yield* read(board);
      const change = yield* measured((env) => changing(before, changes, env));
      yield* commit(id, change);
      const answer = answerOf(change);
      return look
        ? `${answer}\n${yield* changePictured(title, change.after, change.answer)}`
        : answer;
    }),
    erase: Effect.fn(function* ({ board, things }) {
      const { id, board: before } = yield* read(board);
      const change = erasing(before, things);
      if (Result.isFailure(change)) return yield* change.failure;
      return `Removed ${takenOf(yield* commit(id, change.success)).count}.`;
    }),
  } satisfies Handlers<typeof Things, Call | GluonChanges | GluonNames | State>;

  /** Each change said in one line, from what the handler would read: the act
   * and what it acts on. None when what it names isn't there: the approval
   * then says the tool's title, and the call is refused. */
  const describe = {
    add: ({ board, title, things, arrows, elements }) =>
      Effect.map(drawnOn(board, title), (on) =>
        addLine(on, things ?? [], arrows ?? [], elements ?? []),
      ),
    edit: ({ board, changes }) =>
      Effect.map(read(board), ({ title, board: things }) => {
        const named = new Set(changes.map(({ thing }) => thingOn(things, thing)));
        const [one] = named;
        const [change] = changes;
        if (named.has(undefined) || !one || !change) return undefined;
        if (named.size > 1) return said([`Change ${counted(named.size, THINGS)} on `, ""], title);
        const name = nameOf(one, things);
        return changes.length > 1 ? callLine`Change ${name}` : changeLine(change, name);
      }),
    show: ({ board, things: ids }) =>
      Effect.map(read(board), ({ title, board: things }) => {
        if (!ids) return said(["Show all of ", ""], title);
        const named = ids.map((id) => thingOn(things, id));
        const [one] = named;
        if (named.some((each) => !each) || !one) return undefined;
        return named.length === 1
          ? said(["Show ", ""], nameOf(one, things))
          : said([`Show ${counted(named.length, THINGS)} of `, ""], title);
      }),
    erase: ({ board, things: ids }) =>
      Effect.map(read(board), ({ title, board: things }) => {
        const taken = erasure(things, ids);
        if (Result.isFailure(taken)) return undefined;
        const { shapes, arrows, count } = takenOf(taken.success);
        const [one] = shapes;
        if (shapes.length === 1 && one)
          return said(["Remove ", arrows ? ` and ${arrows}` : ""], nameOf(one, things));
        return said([`Remove ${count} from `, ""], title);
      }),
  } satisfies Describers<typeof Things>;

  return { handlers, describe };
};

/** What `Gluons.named` needs, which the kit doesn't export by name. */
type GluonNames = Effect.Services<ReturnType<typeof Gluons.named>>;

/** Each change's thing as its outline line, as it is now, in the order given.
 * Past what an answer holds it stops at a whole line and says so. */
const answerOf = ({ answer, after }: Change<readonly string[]>) => {
  const lines: string[] = [];
  let bytes = 0;
  for (const id of answer) {
    const thing = after.byId.get(id);
    const line = thing ? lineOf(thing, after) : "Removed: it had no text left.";
    bytes += Buffer.byteLength(line) + 1;
    if (bytes > OUTLINE_BYTES)
      return [...lines, "All changes were made: read the outline for the rest."].join("\n");
    lines.push(line);
  }
  return lines.join("\n");
};

/** One change's line: what it does to the thing's words and colour, or else
 * to its place. */
const changeLine = (change: OneChange, name: string) => {
  const { text, stroke, fill, fontSize, textAlign, at, near, size } = change;
  const colour = [fill, stroke].filter((each) => each !== undefined).join(" and ");
  const words = text?.trim();
  if (words)
    return colour
      ? callLine`Write ${words} on ${name} and colour it ${colour}`
      : callLine`Write ${words} on ${name}`;
  if (words !== undefined)
    return colour ? callLine`Clear ${name} and colour it ${colour}` : callLine`Clear ${name}`;
  if (colour) return callLine`Colour ${name} ${colour}`;
  if (fontSize !== undefined || textAlign !== undefined)
    return callLine`Restyle the words on ${name}`;
  if (at || near) return callLine`Move ${name}`;
  return size ? callLine`Resize ${name}` : callLine`Turn ${name}`;
};

/** `callLine` over words made as it runs: `parts` around the names, as a
 * template's are, so only the names shorten. */
const said = (parts: readonly string[], ...names: string[]) =>
  callLine(Object.assign([...parts], { raw: [...parts] }), ...names);

/** "a box", "3 boxes". */
const counted = (count: number, [one, many]: readonly [string, string]) =>
  count === 1 ? one : `${count} ${many}`;

/** What an erase takes: its things (what a removed frame held among them),
 * its arrows in words, and the count of both: "2 things and an arrow". */
const takenOf = ({ named, held, arrows: attached }: Erasure) => {
  const all = [...named, ...held, ...attached];
  const shapes = all.filter(({ type }) => type !== "arrow");
  const lines = all.length - shapes.length;
  const arrows = lines ? counted(lines, ARROWS) : undefined;
  const things = shapes.length ? counted(shapes.length, THINGS) : undefined;
  return { shapes, arrows, count: listed([things, arrows].filter((each) => each !== undefined)) };
};

/** Words joined as a line says a list: "a, b and c". */
const listed = (items: readonly string[]) =>
  items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

const BOXES = ["a box", "boxes"] as const;
const NOTES = ["a note", "notes"] as const;
const ARROWS = ["an arrow", "arrows"] as const;
const THINGS = ["a thing", "things"] as const;
const ITEMS = ["an item", "items"] as const;
/** What a line calls a new thing, by its kind or the editor's type. A `Map`,
 * so a type named from input finds only these. */
const NOUNS = new Map<string, readonly [string, string]>([
  ["box", BOXES],
  ["rectangle", BOXES],
  ["note", NOTES],
  ["stickynote", NOTES],
  ["ellipse", ["an ellipse", "ellipses"]],
  ["diamond", ["a diamond", "diamonds"]],
  ["text", ["a text", "texts"]],
  ["frame", ["a frame", "frames"]],
  ["line", ["a line", "lines"]],
  ["freedraw", ["a pen stroke", "pen strokes"]],
  ["arrow", ARROWS],
  ["label", ["a label", "labels"]],
  ["item", ITEMS],
]);

/** `add`'s line: how many of each it adds, to the board ("Add 2 boxes, a
 * note and 3 arrows to Launch plan", "Add a box and an item to Launch
 * plan"); live items alone are put on it ("Put 2 items on Launch plan"),
 * never by their titles, which only Matter knows, and only once the call
 * runs; a label written alone on a thing already there is said with its
 * words ("Write Unexpected on API"). A label of a thing the call adds is
 * part of that thing. A board the call makes, without an id yet, is said as
 * new ("Add 3 boxes to a new board, Launch plan"). */
const addLine = (
  { id, title, board }: { readonly id: string | undefined; title: string; board: Board },
  things: readonly NewThing[],
  arrows: readonly NewArrow[],
  elements: readonly RawElement[],
) => {
  const isNew = id === undefined;
  const counts = new Map<readonly [string, string], number>();
  const count = (type: unknown) => {
    const noun = (typeof type === "string" && NOUNS.get(type)) || THINGS;
    counts.set(noun, (counts.get(noun) ?? 0) + 1);
  };
  const refs = new Set<unknown>([...things, ...elements].map(({ ref }) => ref));
  const writes: RawElement[] = [];
  for (const thing of things) count("item" in thing ? "item" : thing.kind);
  for (const element of elements) {
    const on = element.containerId;
    if (element.type !== "text" || typeof on !== "string" || !on) count(element.type);
    else if (!refs.has(on)) writes.push(element);
  }
  for (const _ of arrows) count("arrow");
  const [write] = writes;
  if (!counts.size && writes.length === 1 && write) {
    const there = thingOn(board, write.containerId as string);
    const words = typeof write.text === "string" ? write.text.trim() : "";
    return there && words ? callLine`Write ${words} on ${nameOf(there, board)}` : undefined;
  }
  for (const _ of writes) count("label");
  if (!counts.size) return isNew ? callLine`Make an empty board, ${title}` : undefined;
  const to = isNew ? "a new board, " : "";
  const what = [...counts].map(([noun, many]) => counted(many, noun));
  const items = counts.get(ITEMS);
  if (items !== undefined && counts.size === 1)
    return said([`Put ${counted(items, ITEMS)} on ${to}`, ""], title);
  return said([`Add ${listed(what)} to ${to}`, ""], title);
};
