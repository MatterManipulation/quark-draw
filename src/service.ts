// What Draw offers its window and agents. The contract between the backend
// (`src/index.ts`) and the window (`ui/`): both are written to this file.
import { FONT_SIZES, normalizeInputColor } from "@excalidraw/common";
import type { TextAlign as Align } from "@excalidraw/element/types";
import { CodedError, defineService, gluonRefSchema } from "@matter/sdk";
import * as Schema from "effect/Schema";
import { FULL } from "../ui/live-items.js";

export class BoardGone extends CodedError<BoardGone>()("BOARD_GONE", {
  /** The id or title asked for, when no board has it. */
  fields: { board: Schema.optionalKey(Schema.String) },
  message: ({ board }) =>
    board === undefined ? "This board was deleted." : "No board has that id or title.",
  agentGuidance: "List the boards for the ones there are.",
}) {}

export class BoardAmbiguous extends CodedError<BoardAmbiguous>()("BOARD_AMBIGUOUS", {
  /** Each board of that title, newest first: `at` is when it last changed. */
  fields: { boards: Schema.Array(Schema.Struct({ id: Schema.String, at: Schema.String })) },
  message: ({ boards }) => `${boards.length} boards have that title.`,
  agentGuidance: "Call again with the `id` of the one meant; `at` is when each last changed.",
}) {}

export class OneBoardNeeded extends CodedError<OneBoardNeeded>()("ONE_BOARD_NEEDED", {
  message: "Give either a board to draw on or the title of a new one.",
  agentGuidance:
    "Nothing was written. Call again with `board` (a board's id or title) or `title` (makes a new board), not both.",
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
  fields: { thing: Schema.String },
  message: "That takes no text.",
  agentGuidance:
    "Pen strokes, lines, pictures and live items hold no text: add a text beside it instead. A size or alignment needs words on the thing, and a frame's name has neither.",
}) {}

export class TakesNoColor extends CodedError<TakesNoColor>()("TAKES_NO_COLOR", {
  fields: { thing: Schema.String, part: Schema.Literals(["stroke", "fill"]) },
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
  fields: { thing: Schema.String },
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
/** A board as an agent names it, which the boards look up (`boards.ts`). */
const BoardRef = Schema.String.check(Schema.isMinLength(1), Schema.isMaxCodePoints(256)).annotate({
  description: "Its id or title.",
});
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
  },
  rename: {
    input: { board: BoardRef, title: Title },
    output: Schema.String,
    errors: [BoardGone, BoardAmbiguous, StoreFailed],
    tool: {
      title: "Rename a board",
      description: "Names board `board` `title`.",
      describes: true,
    },
  },
  remove: {
    input: { board: BoardRef },
    output: Schema.String,
    errors: [BoardGone, BoardAmbiguous, BoardChanged, StoreFailed],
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

/** The most one call adds, changes or removes, and the most text one thing takes. */
export const ADD_MOST = 200;
export const CHANGE_MOST = 200;
export const ERASE_MOST = 200;
export const TEXT_MOST = 10_000;
/** How far from the origin a thing may be placed, and how large it may be. */
export const COORDINATE = 1_000_000;
export const SIZE_MOST = 20_000;

/** One of the editor's things, by its id as the outline gives it. */
export const ThingId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxCodePoints(256));
/** A new thing's name within one call: short and plain, so `add`'s answer of
 * every new id by its ref stays within what an agent's answer holds. */
export const Ref = Schema.String.check(Schema.isPattern(/^[ -~]{1,32}$/));
/** A new thing's name within one call, or an id already on the board. */
const ThingRef = ThingId.annotate({ description: "A `ref` of this call, or an id on the board." });
const Coordinate = Schema.Finite.check(
  Schema.isBetween({ minimum: -COORDINATE, maximum: COORDINATE }),
);
const Length = Schema.Finite.check(Schema.isBetween({ minimum: 1, maximum: SIZE_MOST }));
const At = Schema.Struct({
  x: Coordinate,
  y: Coordinate,
  center: Schema.optionalKey(Schema.Boolean),
}).annotate({
  description:
    "Its top left corner, in the board's units (the outline's); its centre with `center: true`.",
});
export type At = typeof At.Type;
const Size = Schema.Struct({ w: Length, h: Length });
export const SIDES = ["right", "left", "above", "below"] as const;
const near = (of: typeof ThingId) =>
  Schema.Struct({ of, side: Schema.Literals(SIDES) }).annotate({
    description: "Beside that thing, in the first free place on that side.",
  });
const Near = near(ThingRef);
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
// The editor's own check first: a description goes on the last check, and
// one of the author's own isn't published.
const Color = Schema.String.check(
  Schema.makeFilter(
    (color) => (COLORS as readonly string[]).includes(color) || normalizeInputColor(color) !== null,
    { description: "a palette name or a colour the editor accepts" },
  ),
  Schema.isMaxCodePoints(64),
);
/** How a colour field says what it takes. */
const COLOR_WORDS = `${COLORS.join(", ")} (the editor's palette), or any CSS colour`;
const Words = Schema.String.check(Schema.isMaxCodePoints(TEXT_MOST));
/** The editor's text sizes and alignments, as its pickers offer them. */
const FontSize = Schema.Literals(Object.values(FONT_SIZES)).annotate({
  description: "The editor's S, M, L, XL; 20 by default.",
});
const ALIGNS = ["left", "center", "right"] as const satisfies readonly Align[];
const TextAlign = Schema.Literals(ALIGNS).annotate({
  description: "A label is centred by default.",
});

const RefOf = Ref.annotate({
  description: "Your name for it within this call: up to 32 ASCII characters.",
});
export const NewShape = Schema.Struct({
  ref: RefOf,
  kind: Schema.Literals(KINDS),
  text: Schema.optionalKey(Words).annotate({ description: "Its label; a frame's name." }),
  at: Schema.optionalKey(At),
  near: Schema.optionalKey(Near),
  size: Schema.optionalKey(Size),
  color: Schema.optionalKey(Color).annotate({
    description: `A shape's fill, a text's ink: ${COLOR_WORDS}.`,
  }),
  fontSize: Schema.optionalKey(FontSize),
  textAlign: Schema.optionalKey(TextAlign),
}).check(
  Schema.makeFilter(
    (thing) =>
      (thing.fontSize === undefined && thing.textAlign === undefined) ||
      (!!thing.text?.trim() && thing.kind !== "frame") ||
      "`fontSize` and `textAlign` go with `text`, and not on a frame",
  ),
);
export type NewShape = typeof NewShape.Type;
/** A live item placed on the board: its tile, which its owner draws. It has
 * no text, colour or turn, so none can be given. */
export const NewItem = Schema.Struct({
  ref: RefOf,
  // Each part as Matter holds it in a gluon's reference.
  item: Schema.Struct({
    quark: gluonRefSchema.fields.quark.fields.id,
    kind: gluonRefSchema.fields.kind,
    id: gluonRefSchema.fields.id,
  }).annotate({
    description: "A live item as `matter_gluons` names it: its quark's `id`, its `kind` and `id`.",
  }),
  at: Schema.optionalKey(At),
  near: Schema.optionalKey(Near),
  size: Schema.optionalKey(Size),
});
export type NewItem = typeof NewItem.Type;
export const NewThing = Schema.Union([NewShape, NewItem]);
export type NewThing = typeof NewThing.Type;
export const NewArrow = Schema.Struct({
  from: ThingRef,
  to: ThingRef,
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
  description:
    "The editor's element JSON (the draw skill's format). `ref` names it in this call; `containerId` and bindings take refs or ids.",
});
export type RawElement = typeof RawElement.Type;
/** A turn in radians, clockwise around a thing's centre. */
const Angle = Schema.Finite.annotate({
  description:
    "The turn it ends at, absolute, not added to its turn now: radians clockwise around its centre; 0 is upright.",
});

/** What `edit` does to one thing: its look and words, then its place. */
export const OneChange = Schema.Struct({
  thing: ThingId,
  text: Schema.optionalKey(Words).annotate({
    description:
      'Its new words. "" takes them away (a label goes, a text is removed); left out, they stay.',
  }),
  stroke: Schema.optionalKey(Color).annotate({
    description: "Its outline and label, or a text's, line's or arrow's colour; as `fill` takes.",
  }),
  fill: Schema.optionalKey(Color).annotate({
    description: `A shape's or note's fill: ${COLOR_WORDS}.`,
  }),
  fontSize: Schema.optionalKey(FontSize),
  textAlign: Schema.optionalKey(TextAlign),
  at: Schema.optionalKey(At),
  near: Schema.optionalKey(near(ThingId)),
  size: Schema.optionalKey(Size),
  angle: Schema.optionalKey(Angle),
}).check(
  Schema.makeFilter(
    (change) =>
      Object.keys(change).length > 1 ||
      "Say what to change about this thing: its text, colour, place, size or turn.",
  ),
);
export type OneChange = typeof OneChange.Type;
export const Changes = Schema.Array(OneChange)
  .check(
    Schema.isMinLength(1, { message: "Give at least one change." }),
    Schema.isMaxLength(CHANGE_MOST),
  )
  .annotate({
    description: "An arrow moved, resized or turned on its own lets go of what it joined.",
  });

/** What agents read and draw on a board with, as a person does in its window. */
export const Things = defineService("things", {
  outline: {
    input: {
      board: BoardRef,
      from: Schema.optionalKey(ThingId).annotate({
        description: "Go on from this id, as a long outline's last line says.",
      }),
    },
    output: Schema.String,
    errors: [BoardGone, BoardAmbiguous, ThingGone],
    tool: {
      title: "Read a board",
      description:
        "The board as text: its name, what the person selected, a line per thing (id, kind, text, place, size, colour, frame) and per arrow. Read it before changing a board.",
      read: true,
    },
  },
  look: {
    input: {
      board: BoardRef,
      things: Schema.optionalKey(
        Schema.Array(ThingId).check(Schema.isMinLength(1), Schema.isMaxLength(ERASE_MOST)),
      ).annotate({ description: "Ids to look around; the whole board without." }),
    },
    output: Schema.String,
    errors: [BoardGone, BoardAmbiguous, ThingGone, PageUnanswered],
    tool: {
      title: "Look at a board",
      description:
        "A picture of the board, or of the region around `things`, as the person sees it. Use it when layout matters.",
      read: true,
    },
  },
  show: {
    input: {
      board: BoardRef,
      things: Schema.optionalKey(
        Schema.Array(ThingId).check(Schema.isMinLength(1), Schema.isMaxLength(ERASE_MOST)),
      ).annotate({ description: "Ids to bring into view; the whole board without." }),
    },
    output: Schema.String,
    errors: [BoardGone, BoardAmbiguous, ThingGone, BoardNotOpen],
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
      board: Schema.optionalKey(BoardRef),
      title: Schema.optionalKey(Title).annotate({
        description: "Instead of `board`: makes a board of this title and draws on it.",
      }),
      things: Schema.optionalKey(
        Schema.Array(NewThing).check(
          Schema.isMaxLength(ADD_MOST),
          Schema.makeFilter(
            (things) => new Set(things.map(({ ref }) => ref)).size === things.length,
            { description: "each `ref` once" },
          ),
        ),
      ),
      arrows: Schema.optionalKey(Schema.Array(NewArrow).check(Schema.isMaxLength(ADD_MOST))),
      elements: Schema.optionalKey(Schema.Array(RawElement).check(Schema.isMaxLength(ADD_MOST))),
    },
    output: Schema.Struct({
      /** The new board's id, when `title` made one. */
      board: Schema.optionalKey(BoardId),
      made: Schema.Record(Schema.String, Schema.String),
      arrows: Schema.Array(Schema.String),
      elements: Schema.Array(Schema.String),
    }),
    errors: [
      BoardGone,
      BoardAmbiguous,
      OneBoardNeeded,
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
        "Adds things, live items, arrows and `elements` (lines, pen strokes, any style) to `board`, or to a new one called `title`; answers new ids by `ref`. Give `at` for an exact place, `near` to go beside a thing, or neither for free space.",
      describes: true,
    },
  },
  edit: {
    input: {
      board: BoardRef,
      changes: Changes,
    },
    output: Schema.String,
    errors: [
      BoardGone,
      BoardAmbiguous,
      ThingGone,
      TakesNoText,
      TakesNoColor,
      DoesNotTurn,
      ThingChanged,
      ThingTooLarge,
      PageUnanswered,
      BoardFull,
      StoreFailed,
    ],
    tool: {
      title: "Change things",
      description:
        "Changes things' words, colour, place, size or turn, in order, all or none; shapes grow to fit, and labels, arrows and a frame's things follow. Answers each one's outline line, or says it was removed.",
      describes: true,
    },
  },
  erase: {
    input: {
      board: BoardRef,
      things: Schema.Array(ThingId).check(Schema.isMinLength(1), Schema.isMaxLength(ERASE_MOST)),
    },
    output: Schema.String,
    errors: [
      BoardGone,
      BoardAmbiguous,
      ThingGone,
      ThingChanged,
      ThingTooLarge,
      BoardFull,
      StoreFailed,
    ],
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
