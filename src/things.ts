// The one place the backend reads a thing's text: the four fields that decide
// which of two copies of a thing is kept; and, for what a purge keeps of a
// deleted thing, its place in the order. Everything else in the
// text is the editor's, kept as it came.
import * as Schema from "effect/Schema";

/** What the backend reads of one of the editor's things. */
const Read = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxCodePoints(256)),
    version: Schema.Int,
    versionNonce: Schema.Int,
    isDeleted: Schema.Boolean,
  }),
);
// The editor's other fields are its own: they are left in the text unread,
// so this decode ignores them instead of refusing them.
const decode = Schema.decodeUnknownOption(Read, { onExcessProperty: "ignore" });

export interface Thing {
  readonly id: string;
  readonly version: number;
  readonly nonce: number;
  readonly deleted: boolean;
  /** The editor's text, whole. */
  readonly text: string;
}

/** By id, the version and nonce of each thing an agent's change read. */
export type Read = ReadonlyMap<string, Pick<Thing, "version" | "nonce">>;

/** `text` as a thing, or nothing when it isn't a JSON object with those four fields. */
export const readThing = (text: string): Thing | undefined => {
  const read = decode(text);
  if (read._tag === "None") return undefined;
  const { id, version, versionNonce, isDeleted } = read.value;
  return { id, version, nonce: versionNonce, deleted: isDeleted, text };
};

/** What a purge reads of a deleted thing besides the four fields: its place
 * in the order. */
const Kept = Schema.fromJsonString(
  Schema.Struct({ index: Schema.optionalKey(Schema.NullOr(Schema.String)) }),
);
const decodeKept = Schema.decodeUnknownOption(Kept, { onExcessProperty: "ignore" });

/** `thing`, deleted, with its content cleared: its tombstone's text. What
 * the rule compares stays, its version and nonce, so a later copy that
 * wouldn't have beaten the deleted one doesn't beat this one either. It is
 * always a rectangle, whatever the thing was: the one kind the editor reads
 * with nothing else given (a line, arrow or pen stroke without its points
 * stops a board from opening), and a deleted thing's kind is never read. */
export const tombstoneOf = (thing: Thing): string => {
  const read = decodeKept(thing.text);
  const index = read._tag === "Some" ? read.value.index : undefined;
  return JSON.stringify({
    id: thing.id,
    type: "rectangle",
    version: thing.version,
    versionNonce: thing.nonce,
    isDeleted: true,
    ...(index === undefined ? {} : { index }),
  });
};

/** Which copy of a thing the board keeps, by the editor's own rule
 * (`shouldDiscardRemoteElement`, `editor/excalidraw/data/reconcile.ts`): the higher
 * version, and on a tie the lower nonce. `same` is a sent copy with the
 * stored one's version and nonce: it changes nothing and doesn't lose. */
export const kept = (
  sent: Pick<Thing, "version" | "nonce">,
  stored: Pick<Thing, "version" | "nonce"> | undefined,
): "sent" | "stored" | "same" => {
  if (!stored) return "sent";
  if (sent.version !== stored.version) return sent.version > stored.version ? "sent" : "stored";
  if (sent.nonce === stored.nonce) return "same";
  return sent.nonce < stored.nonce ? "sent" : "stored";
};
