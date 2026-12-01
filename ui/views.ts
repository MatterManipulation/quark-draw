import { defineViews } from "@matter/sdk/window";
import * as Schema from "effect/Schema";

/** The window's one place, a board by its id (with none, the newest board or
 * the empty state), and the gluon kind other quarks hold: `held-board` draws
 * one board wherever it is held, and opens it at its place, `board`. */
export const views = defineViews({
  board: { title: "Board", params: Schema.Struct({ id: Schema.optionalKey(Schema.String) }) },
  "held-board": { title: "Board", gluon: { place: "board" } },
});
