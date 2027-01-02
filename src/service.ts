// What Draw offers its window and agents. The contract between the backend
// (`src/index.ts`) and the window (`ui/`): both are written to this file.
import { FONT_SIZES, normalizeInputColor } from "@excalidraw/common";
import type { TextAlign as Align } from "@excalidraw/element/types";
import { CodedError, defineService, gluonRefSchema } from "@matter/sdk";
import * as Schema from "effect/Schema";
import { FULL } from "../ui/live-items.js";

export class BoardGone extends CodedError<BoardGone>()("BOARD_GONE", {
  message: "This board was deleted.",
  agentGuidance: "List the boards again: this one no longer exists.",
}) {}

export class BoardNotOpen extends CodedError<BoardNotOpen>()("BOARD_NOT_OPEN", {
  message: "No window shows this board.",
  agentGuidance:
    "Open it first: `matter_window_open` with quark `draw`, view `board` and params `{ id }`. Then ask again.",
}) {}

export class BoardChanged extends CodedError<BoardChanged>()("BOARD_CHANGED", {
  message: "This board changed while you were deciding.",
  guidance: "Look at it again, then delete it if you still want to.",
}) {}

export class StoreFailed extends CodedError<StoreFailed>()("STORE_FAILED", {
  fields: { cause: Schema.Defect() },
  message: "Draw couldn't save this.",
}) {}

/** A board holds no more: its content crosses whole when it opens. */
export class BoardFull extends CodedError<BoardFull>()("BOARD_FULL", {
  message: "This board is full.",
  guidance: "Remove something from it, or start another board.",
}) {}

/** A change the backend couldn't read as one of the editor's things. */
export class ThingUnreadable extends CodedError<ThingUnreadable>()("THING_UNREADABLE", {
  message: "Draw couldn't read a change to this board.",
}) {}

export class ThingGone extends CodedError<ThingGone>()("THING_GONE", {
  /** The id or ref asked for. */
  fields: { thing: Schema.String },
  message: "That is no longer on the board.",
  agentGuidance: "Read the board's outline again for the ids on it now.",
}) {}

export class TakesNoText extends CodedError<TakesNoText>()("TAKES_NO_TEXT", {
  message: "That takes no text.",
  agentGuidance:
    "Pen strokes, lines, pictures and live items hold no text: add a text beside it instead. A size or alignment needs words on the thing, and a frame's name has neither.",
}) {}

export class TakesNoColor extends CodedError<TakesNoColor>()("TAKES_NO_COLOR", {
  fields: { part: Schema.Literals(["stroke", "fill"]) },
  message: ({ part }) => (part === "fill" ? "That has no fill." : "That has no stroke."),
  agentGuidance:
    "Texts, arrows and frames have no fill, frames no stroke, and live items neither (their owner draws them): a text's colour is its `stroke`.",
}) {}

/** A board holds as many live items as it can (`LIVE_ITEMS_MOST`). */
export class LiveItemsFull extends CodedError<LiveItemsFull>()("LIVE_ITEMS_FULL", {
  message: FULL,
  agentGuidance:
    "Nothing was added. Remove a live item from this board (erase its tile), or put it on another board.",
}) {}

export class DoesNotTurn extends CodedError<DoesNotTurn>()("DOES_NOT_TURN", {
  message: "That doesn't turn.",
  agentGuidance: "Frames, live items and elbow arrows stay upright: turn what is in it instead.",
}) {}

/** One of an agent's raw elements the editor wouldn't take as written. */
export class ElementMalformed extends CodedError<ElementMalformed>()("ELEMENT_MALFORMED", {
  /** Which element, and what is wrong with it, in one plain line. */
  fields: { problem: Schema.String },
  message: ({ problem }) => problem,
  agentGuidance: "Nothing was written. Fix that element as the draw skill shows, then add again.",
}) {}

/** A thing an agent's change made past what one stored thing holds. */
export class ThingTooLarge extends CodedError<ThingTooLarge>()("THING_TOO_LARGE", {
  message: "That is too large to keep on a board.",
  agentGuidance:
    "Nothing was written. Make it smaller: fewer points, groups or words in one thing.",
}) {}

export class ThingChanged extends CodedError<ThingChanged>()("THING_CHANGED", {
  message: "The board changed while this was being done.",
  agentGuidance: "Nothing was written. Read the outline again, then repeat the change.",
}) {}

/** Matter's page measures text and draws pictures for the backend, which has
 * no fonts or canvas; it didn't answer in time. */
export class PageUnanswered extends CodedError<PageUnanswered>()("PAGE_UNANSWERED", {
  message: "Matter's window didn't answer in time.",
  agentGuidance:
    "Draw measures text and draws boards in Matter's window; nothing was written. Try once more, and if it fails again, tell the person.",
}) {}

/** A board's own id, made by the backend. */
export const BoardId = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,64}$/));
/** What a person or an agent may call a board. */
export const Title = Schema.String.check(
  Schema.isPattern(/\S/),
  Schema.isMaxCodePoints(120),
  Schema.makeFilter((title) => !/\p{Cc}/u.test(title)),
);

/** One board as the list shows it: `at` is when it last changed, `things`
 * how many things are on it (deleted ones don't count). */
export const Board = Schema.Struct({
  id: BoardId,
  title: Title,
  at: Schema.String,
  things: Schema.Int,
});
export type Board = typeof Board.Type;

/** The most one thing's text may hold, and the most things one commit takes. */
export const THING_MAX = 1_048_576;
export const COMMIT_MOST = 500;
export const SELECTED_MOST = 500;

/** One thing on a board exactly as the editor wrote it: JSON text of one
 * Excalidraw element. The backend reads a few of its fields and keeps the
 * rest as it came. */
export const ThingText = Schema.String.check(Schema.isMaxCodePoints(THING_MAX));

/** A board's content, live: every thing by its id, deleted ones included
 * (the editor needs them to keep a deleted thing deleted), and what the
 * person has selected in the place they last touched. */
export const Scene = Schema.Struct({
  // Measured on their way in, not here: Matter checks a state whole at every change.
  things: Schema.Record(Schema.String, Schema.String),
  selected: Schema.Array(Schema.String),
  /** What an agent last asked to be brought into view (all of the board
   * when none are named), and how many times one asked: a place goes there
   * each time the count grows while it shows the board. */
  shown: Schema.Struct({ things: Schema.Array(Schema.String), asks: Schema.Int }),
});
export type Scene = typeof Scene.Type;

/** The boards, newest first. */
export const Boards = defineService("boards", {
  state: Schema.Struct({ boards: Schema.Array(Board) }),
  list: {
    output: Schema.Array(Board),
    tool: {
      title: "List boards",
      description: "Every board, newest first, as `[{id, title, at, things}]`.",
      read: true,
    },
  },
  create: {
    input: { title: Schema.optionalKey(Title) },
    output: Board,
    errors: [StoreFailed],
    tool: {
      title: "New board",
      description: "Makes an empty board, named `title` if given, and answers with it.",
    },
  },
  rename: {
    input: { board: BoardId, title: Title },
    output: Schema.String,
    errors: [BoardGone, StoreFailed],
    tool: {
      title: "Rename a board",
      description: "Names board `board` `title`.",
      describes: true,
    },
  },
  remove: {
    input: { board: BoardId },
    output: Schema.String,
    errors: [BoardGone, BoardChanged, StoreFailed],
    tool: {
      title: "Delete a board",
      description: "Deletes board `board` and everything on it, once the person approves.",
      destructive: true,
      asks: true,
    },
  },
});

/** One board's content and the one door every change to it takes. */
export const BoardScene = defineService("board", {
  /** Followed by every place that shows the board. */
  scene: { input: { board: BoardId }, state: Scene, errors: [BoardGone, StoreFailed] },
  /** Keeps the newer of each thing and answers the ids whose stored version
   * was newer than the one sent (`lost`): the sender takes the stored one. */
  commit: {
    input: {
      board: BoardId,
      things: Schema.Array(ThingText).check(Schema.isMaxLength(COMMIT_MOST)),
    },
    output: Schema.Struct({ lost: Schema.Array(Schema.String) }),
    errors: [BoardGone, BoardFull, ThingUnreadable, StoreFailed],
  },
  /** What the person has selected, from the place they last touched. */
  select: {
    input: {
      board: BoardId,
      ids: Schema.Array(Schema.String).check(Schema.isMaxLength(SELECTED_MOST)),
    },
    errors: [BoardGone],
  },
});

/** The most one call adds or removes, and the most text one thing takes. */
export const ADD_MOST = 200;
export const ERASE_MOST = 200;
export const TEXT_MOST = 10_000;
/** How far from the origin a thing may be placed, and how large it may be. */
export const COORDINATE = 1_000_000;
export const SIZE_MOST = 20_000;

/** A limit no agent needs before it meets it: the JSON Schema agents read
 * leaves it out, and a refusal says it. */
const limit = <T>(holds: (value: T) => boolean, says: string) =>
  // An empty schema of its own: without one, a description after it isn't published.
  Schema.makeFilter<T>((value) => holds(value) || says, { toJsonSchema: () => ({}) });
const between = (least: number, most: number) =>
  limit<number>(
    (value) => value >= least && value <= most,
    `Give a number from ${least} to ${most}`,
  );
/** Counted in code points; never more than its length. */
const upTo = (most: number) =>
  limit<string>(
    (text) => text.length <= most || [...text].length <= most,
    `Give at most ${most} characters`,
  );
const atMost = (most: number) =>
  limit<readonly unknown[]>(({ length }) => length <= most, `Give at most ${most} in one call`);

/** One of the editor's things, by its id as the outline gives it. */
export const ThingId = Schema.String.check(
  limit((id) => id !== "", "Give an id: this one is empty"),
  upTo(256),
);
const Ids = Schema.Array(ThingId).check(
  limit(({ length }) => length > 0, "Name at least one thing"),
  Schema.isMaxLength(ERASE_MOST, { message: `Give at most ${ERASE_MOST} in one call` }),
);
/** A new thing's name within one call: short and plain, so `add`'s answer of
 * every new id by its ref stays within what an agent's answer holds. */
export const Ref = Schema.String.check(
  Schema.isPattern(/^[ -~]{1,32}$/, { message: "Give a `ref` of 1 to 32 ASCII characters" }),
);
const Coordinate = Schema.Finite.check(between(-COORDINATE, COORDINATE));
const Length = Schema.Finite.check(between(1, SIZE_MOST));
const At = Schema.Struct({
  x: Coordinate,
  y: Coordinate,
  center: Schema.optionalKey(Schema.Boolean),
}).annotate({ description: "Its top left, or its centre with `center: true`." });
export type At = typeof At.Type;
const Size = Schema.Struct({ w: Length, h: Length });
export const SIDES = ["right", "left", "above", "below"] as const;
const near = (of: string) =>
  Schema.Struct({
    of: ThingId.annotate({ description: of }),
    side: Schema.Literals(SIDES),
  }).annotate({ description: "The first free place on that side of it." });
export const KINDS = ["box", "ellipse", "diamond", "note", "text", "frame"] as const;
export type Kind = (typeof KINDS)[number];
/** The editor's palette by name (its shades for fills and inks), or any colour
 * the editor accepts. */
export const COLORS = [
  "black",
  "white",
  "transparent",
  "gray",
  "red",
  "pink",
  "grape",
  "violet",
  "blue",
  "cyan",
  "teal",
  "green",
  "yellow",
  "orange",
  "bronze",
] as const;
const Color = Schema.String.check(
  limit(
    (color) => (COLORS as readonly string[]).includes(color) || normalizeInputColor(color) !== null,
    "Give a palette name or a CSS colour",
  ),
  upTo(64),
);
const Words = Schema.String.check(upTo(TEXT_MOST));
/** The editor's text sizes and alignments, as its pickers offer them. */
const FontSize = Schema.Literals(Object.values(FONT_SIZES));
const ALIGNS = ["left", "center", "right"] as const satisfies readonly Align[];
const TextAlign = Schema.Literals(ALIGNS);

/** A live item's address, each part as Matter holds it in a gluon's reference. */
const Item = Schema.Struct({
  quark: gluonRefSchema.fields.quark.fields.id,
  kind: gluonRefSchema.fields.kind,
  id: Schema.String.check(
    limit(Schema.is(gluonRefSchema.fields.id), "Give the item's `id` as `matter_gluons` names it"),
  ),
});
const ThingFields = Schema.Struct({
  ref: Ref.annotate({
    description: "Your name for it within this call: up to 32 ASCII characters.",
  }),
  kind: Schema.optionalKey(Schema.Literals(KINDS)),
  item: Schema.optionalKey(Item).annotate({
    description:
      "A live item as `matter_gluons` names it (its quark's `id`, its `kind` and `id`), without text or colour.",
  }),
  text: Schema.optionalKey(Words).annotate({ description: "Its label; a frame's name." }),
  at: Schema.optionalKey(At),
  near: Schema.optionalKey(near("A `ref` of this call, or an id on the board.")),
  size: Schema.optionalKey(Size),
  color: Schema.optionalKey(Color).annotate({
    description: `A shape's fill, a text's ink: ${COLORS.join(", ")}, or any CSS colour.`,
  }),
  fontSize: Schema.optionalKey(FontSize).annotate({ description: "20 by default." }),
  textAlign: Schema.optionalKey(TextAlign),
});
type ThingFields = typeof ThingFields.Type;
/** A thing the editor makes. */
export type NewShape = Omit<ThingFields, "kind" | "item"> & Required<Pick<ThingFields, "kind">>;
/** A live item placed on the board: its tile, which its owner draws. It has
 * no text, colour or turn, so none can be given. */
export type NewItem = Pick<ThingFields, "ref" | "at" | "near" | "size"> &
  Required<Pick<ThingFields, "item">>;
export type NewThing = NewShape | NewItem;
/** What is wrong with a new thing's fields taken together, if anything. */
const misfit = ({ kind, item, text, color, fontSize, textAlign }: ThingFields) => {
  if (!kind === !item) return "Give a thing either a `kind` or a live `item`";
  const styled = fontSize !== undefined || textAlign !== undefined;
  if (item && (styled || text !== undefined || color !== undefined))
    return "A live item takes no `text`, `color`, `fontSize` or `textAlign`: its owner draws it";
  return styled && (!text?.trim() || kind === "frame")
    ? "`fontSize` and `textAlign` go with `text`, and not on a frame"
    : undefined;
};
export const NewThing = ThingFields.check(Schema.makeFilter(misfit)).pipe(
  Schema.refine((thing): thing is NewThing => !thing.kind !== !thing.item),
);
export const NewArrow = Schema.Struct({
  from: ThingId.annotate({ description: "A `ref` of this call, or an id on the board; `to` too." }),
  to: ThingId,
  text: Schema.optionalKey(Words),
  fontSize: Schema.optionalKey(FontSize),
}).check(
  Schema.makeFilter(
    (arrow) =>
      arrow.fontSize === undefined || !!arrow.text?.trim() || "`fontSize` goes with `text`",
  ),
);
export type NewArrow = typeof NewArrow.Type;
/** One of the editor's own elements as JSON, which the editor's code checks
 * and completes (`./elements.ts`). */
export const RawElement = Schema.Record(Schema.String, Schema.Json).annotate({
  description: "The editor's element JSON: read the draw skill for its format.",
});
export type RawElement = typeof RawElement.Type;
/** A turn in radians, clockwise around a thing's centre. */
const Angle = Schema.Finite.annotate({
  description: "The turn it ends at, absolute: radians clockwise around its centre; 0 is upright.",
});

/** What agents read and draw on a board with, as a person does in its window. */
export const Things = defineService("things", {
  outline: {
    input: {
      board: BoardId,
      from: Schema.optionalKey(ThingId).annotate({
        description: "Go on from this id, as a long outline's last line says.",
      }),
    },
    output: Schema.String,
    errors: [BoardGone, ThingGone],
    tool: {
      title: "Read a board",
      description:
        "The board as text: its name, what the person selected, a line per thing (id, kind, text, place, size, frame) and per arrow. Read it before changing a board.",
      read: true,
    },
  },
  look: {
    input: {
      board: BoardId,
      things: Schema.optionalKey(Ids).annotate({ description: "Ids; the whole board without." }),
    },
    output: Schema.String,
    errors: [BoardGone, ThingGone, PageUnanswered],
    tool: {
      title: "Look at a board",
      description:
        "A picture of the board, or of the region around `things`, as the person sees it. Use it when layout matters.",
      read: true,
    },
  },
  show: {
    input: {
      board: BoardId,
      things: Schema.optionalKey(Ids).annotate({ description: "Ids; the whole board without." }),
    },
    output: Schema.String,
    errors: [BoardGone, ThingGone, BoardNotOpen],
    tool: {
      title: "Show things to the person",
      description:
        "Moves the board's open window to `things`, or to the whole board, changing nothing on it. `matter_screenshot` then pictures what the person sees, live items included.",
      // Nothing kept changes, but it moves what is in front of the person:
      // not a read, as Matter's own `matter_window_open` isn't.
      describes: true,
    },
  },
  add: {
    input: {
      board: BoardId,
      things: Schema.optionalKey(
        Schema.Array(NewThing).check(
          atMost(ADD_MOST),
          limit(
            (things) => new Set(things.map(({ ref }) => ref)).size === things.length,
            "Give each thing a `ref` of its own",
          ),
        ),
      ),
      arrows: Schema.optionalKey(Schema.Array(NewArrow).check(atMost(ADD_MOST))),
      elements: Schema.optionalKey(Schema.Array(RawElement).check(atMost(ADD_MOST))),
    },
    output: Schema.Struct({
      made: Schema.Record(Schema.String, Schema.String),
      arrows: Schema.Array(Schema.String),
      elements: Schema.Array(Schema.String),
    }),
    errors: [
      BoardGone,
      ThingGone,
      ElementMalformed,
      ThingChanged,
      ThingTooLarge,
      PageUnanswered,
      LiveItemsFull,
      BoardFull,
      StoreFailed,
    ],
    tool: {
      title: "Draw on a board",
      description:
        "Adds `things` (each a `kind` or a live `item`), `arrows` between them or what is there, and `elements` (lines, pen strokes, any style); answers new ids by `ref`. Give `at`, `near`, or neither for free space.",
      describes: true,
    },
  },
  edit: {
    input: {
      board: BoardId,
      thing: ThingId,
      text: Schema.optionalKey(Words).annotate({
        description:
          'Its new words. "" takes them away (a label goes, a text is removed); left out, they stay.',
      }),
      stroke: Schema.optionalKey(Color).annotate({
        description:
          "Its outline and label, or a text's, line's or arrow's colour; as `fill` takes.",
      }),
      fill: Schema.optionalKey(Color).annotate({
        description: "A shape's or note's fill: a name `matter_draw_add` lists, or any CSS colour.",
      }),
      fontSize: Schema.optionalKey(FontSize),
      textAlign: Schema.optionalKey(TextAlign),
    },
    output: Schema.String,
    errors: [
      BoardGone,
      ThingGone,
      TakesNoText,
      TakesNoColor,
      ThingChanged,
      ThingTooLarge,
      PageUnanswered,
      BoardFull,
      StoreFailed,
    ],
    tool: {
      title: "Change a thing",
      description:
        "Replaces `thing`'s text (a label, note, text or frame's name; its shape grows to fit), sizes or aligns its words, or recolours it. Answers its outline line, or says it was removed.",
      describes: true,
    },
  },
  move: {
    input: {
      board: BoardId,
      thing: ThingId,
      at: Schema.optionalKey(At),
      near: Schema.optionalKey(near("An id on the board.")),
      size: Schema.optionalKey(Size),
      angle: Schema.optionalKey(Angle),
    },
    output: Schema.String,
    errors: [
      BoardGone,
      ThingGone,
      DoesNotTurn,
      ThingChanged,
      ThingTooLarge,
      PageUnanswered,
      BoardFull,
      StoreFailed,
    ],
    tool: {
      title: "Move a thing",
      description:
        "Moves `thing` to `at` or beside another (`near`), resizes or turns it, and answers its outline line; its label, arrows and a frame's things follow. An arrow moved, resized or turned on its own lets go of what it joined.",
      describes: true,
    },
  },
  erase: {
    input: {
      board: BoardId,
      things: Ids,
    },
    output: Schema.String,
    errors: [BoardGone, ThingGone, ThingChanged, ThingTooLarge, BoardFull, StoreFailed],
    tool: {
      title: "Remove things",
      description:
        "Removes `things` from the board, with the arrows attached to them and what a removed frame holds. Answers how many things and arrows went.",
      describes: true,
    },
  },
});

/** Text an agent's change needs measured in the board's real fonts: each
 * font (the editor's font string) with the lines to measure in it. */
export const Measure = Schema.Struct({
  id: Schema.String,
  fonts: Schema.Array(Schema.Struct({ font: Schema.String, texts: Schema.Array(Schema.String) })),
});
export type Measure = typeof Measure.Type;
/** A picture an agent asked for: the things in a region of a board (the
 * editor's text of each), drawn at `scale`. */
export const Picture = Schema.Struct({
  id: Schema.String,
  things: Schema.Array(Schema.String),
  region: Schema.Struct({ x: Schema.Finite, y: Schema.Finite, w: Schema.Finite, h: Schema.Finite }),
  scale: Schema.Finite,
});
export type Picture = typeof Picture.Type;

/** What only Matter's page can do for the backend, which has no fonts or
 * canvas: each ask waits in `asks`, which the Controller follows and
 * answers. An answer to an ask no longer waiting changes nothing. */
export const Page = defineService("page", {
  asks: Schema.Struct({ measures: Schema.Array(Measure), pictures: Schema.Array(Picture) }),
  /** Widths in the order asked: one list per font, one width per text. */
  measured: {
    input: { ask: Schema.String, widths: Schema.Array(Schema.Array(Schema.Finite)) },
  },
  /** The picture as a base64 PNG. */
  drew: { input: { ask: Schema.String, png: Schema.String } },
  failed: { input: { ask: Schema.String, message: Schema.String } },
});
