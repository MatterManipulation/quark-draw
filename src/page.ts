// What the backend asks of Matter's page, which has the board's fonts and a
// canvas: text measured in the real font, and a picture of a board. Each ask
// waits in `Page.asks`, which the UI's Controller follows and answers; it is
// bounded by time, and an answer that comes after it stopped waiting changes
// nothing.
import { randomUUID } from "node:crypto";
import { State } from "@matter/sdk/backend";
import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import { type Measure, Page, PageUnanswered, type Picture } from "./service.js";

/** How long an ask waits for the page. Measuring is quick; a picture of a
 * large board loads its fonts and draws it whole. */
export const MEASURE_WAIT = "10 seconds";
export const PICTURE_WAIT = "20 seconds";
/** The largest picture the page may hand back. */
export const PICTURE_MAX_BYTES = 3 * 1024 * 1024;
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The most of the page's own words a defect keeps. */
const ERROR_CHARS = 500;

/** Widths by font string, then by text. */
export type Widths = ReadonlyMap<string, ReadonlyMap<string, number>>;

type Answer<A> = Deferred.Deferred<A>;
type Waiting =
  | { readonly kind: "measure"; readonly fonts: Measure["fonts"]; answer: Answer<Widths> }
  | {
      readonly kind: "picture";
      answer: Answer<Uint8Array>;
    };

/** A failure the page reported, or an answer that doesn't fit its ask: the
 * page's code failing, which is a bug, so the waiting call dies with it. */
const pageFailed = (message: string) =>
  new Error(`Matter's window failed: ${message.slice(0, ERROR_CHARS)}`);

/** The widths in the order the measure asked them, or a reason they don't fit it. */
export const widthsOf = (
  fonts: Measure["fonts"],
  widths: readonly (readonly number[])[],
): Widths | string => {
  if (widths.length !== fonts.length) return "an answer for each font";
  const by = new Map<string, Map<string, number>>();
  for (const [index, { font, texts }] of fonts.entries()) {
    const each = widths[index];
    if (each?.length !== texts.length) return "a width for each text";
    const known = new Map<string, number>();
    for (const [at, text] of texts.entries()) {
      const width = each[at];
      if (width === undefined || !(width >= 0)) return "widths of zero or more";
      known.set(text, width);
    }
    by.set(font, known);
  }
  return by;
};

/** The page's picture as bytes, or why it isn't one. */
export const pictureOf = (png: string): Uint8Array | string => {
  const data = new Uint8Array(Buffer.from(png, "base64"));
  if (data.length > PICTURE_MAX_BYTES) return "a picture too large";
  if (!PNG.every((byte, index) => data[index] === byte)) return "a picture that isn't a PNG";
  return data;
};

export const makePage = Effect.gen(function* () {
  const state = yield* State.memory(Page.asks, { measures: [], pictures: [] });
  /** Each ask's answer, by its id, for as long as its entry is in `asks`. */
  const waiting = yield* Ref.make<ReadonlyMap<string, Waiting>>(new Map());

  /** Puts the ask in `asks` until it is answered or its time runs out. */
  const ask = <A>(
    id: string,
    wait: Waiting & { answer: Answer<A> },
    show: (draft: { measures: Measure[]; pictures: Picture[] }) => void,
    hide: (draft: { measures: Measure[]; pictures: Picture[] }) => void,
    duration: Duration.Input,
  ) =>
    Effect.acquireUseRelease(
      Effect.andThen(
        Ref.update(waiting, (all) => new Map(all).set(id, wait)),
        state.change(show),
      ),
      () =>
        Deferred.await(wait.answer).pipe(
          Effect.timeoutOrElse({
            duration,
            orElse: () => Effect.fail(new PageUnanswered()),
          }),
        ),
      () =>
        Effect.andThen(
          Ref.update(waiting, (all) => {
            const left = new Map(all);
            left.delete(id);
            return left;
          }),
          state.change(hide),
        ),
    );

  /** Measures each text in its font, as the editor measures it in the page. */
  const measure = (fonts: Measure["fonts"]) =>
    Effect.gen(function* () {
      const id = randomUUID();
      const answer = yield* Deferred.make<Widths>();
      return yield* ask(
        id,
        { kind: "measure", fonts, answer },
        (draft) => {
          draft.measures.push({
            id,
            fonts: fonts.map(({ font, texts }) => ({ font, texts: [...texts] })),
          });
        },
        (draft) => {
          draft.measures = draft.measures.filter((each) => each.id !== id);
        },
        MEASURE_WAIT,
      );
    });

  /** A picture of `things` (the editor's texts) within `region`, drawn at `scale`. */
  const draw = (things: readonly string[], region: Picture["region"], scale: number) =>
    Effect.gen(function* () {
      const id = randomUUID();
      const answer = yield* Deferred.make<Uint8Array>();
      return yield* ask(
        id,
        { kind: "picture", answer },
        (draft) => {
          draft.pictures.push({ id, things: [...things], region, scale });
        },
        (draft) => {
          draft.pictures = draft.pictures.filter((each) => each.id !== id);
        },
        PICTURE_WAIT,
      );
    });

  /** Settles the ask waiting under `id`; one no longer waiting takes nothing. */
  const settle = (id: string, how: (wait: Waiting) => Effect.Effect<boolean>) =>
    Effect.flatMap(Ref.get(waiting), (all) => {
      const wait = all.get(id);
      return wait ? Effect.asVoid(how(wait)) : Effect.void;
    });

  return {
    measure,
    draw,
    /** What the Controller follows and answers. */
    handlers: {
      asks: state,
      measured: ({ ask: id, widths }: { ask: string; widths: readonly (readonly number[])[] }) =>
        settle(id, (wait) => {
          if (wait.kind !== "measure")
            return Deferred.die(wait.answer, pageFailed("a measure for a picture"));
          const known = widthsOf(wait.fonts, widths);
          return typeof known === "string"
            ? Deferred.die(wait.answer, pageFailed(`its measure lacked ${known}`))
            : Deferred.succeed(wait.answer, known);
        }),
      drew: ({ ask: id, png }: { ask: string; png: string }) =>
        settle(id, (wait) => {
          if (wait.kind !== "picture")
            return Deferred.die(wait.answer, pageFailed("a picture for a measure"));
          const picture = pictureOf(png);
          return typeof picture === "string"
            ? Deferred.die(wait.answer, pageFailed(`it drew ${picture}`))
            : Deferred.succeed(wait.answer, picture);
        }),
      failed: ({ ask: id, message }: { ask: string; message: string }) =>
        settle(id, (wait) => Deferred.die(wait.answer as Answer<unknown>, pageFailed(message))),
    },
  };
});

export type PageAsks = Effect.Success<typeof makePage>;
