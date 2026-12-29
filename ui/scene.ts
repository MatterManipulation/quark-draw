// What crosses between a board's places and its store, decided without the
// editor: what waits in the board's outbox, which batch goes next, what an
// answer and a state tell of what the store holds, and what an editor opens
// with. Pure, so it is tested without the editor. Which of two copies of a
// thing wins is the backend's rule, `kept`: the higher version, and on a tie
// the lower nonce ("newest wins").
import { COMMIT_MOST, SELECTED_MOST, THING_MAX } from "../src/service.js";
import { kept } from "../src/things.js";

/** The fields of an editor's element this module reads; the rest crosses as it is. */
export interface Element {
  readonly id: string;
  readonly version: number;
  readonly versionNonce: number;
  readonly isDeleted?: boolean;
  readonly index?: string | null;
}

/** One copy of a thing: its version and nonce together. */
export interface Revision {
  readonly version: number;
  readonly nonce: number;
}

export const revisionOf = (element: Element): Revision => ({
  version: element.version,
  nonce: element.versionNonce,
});

/** Whether `copy` wins over `other`, by the backend's rule; it wins over none. */
export const beats = (copy: Revision, other: Revision | undefined) => kept(copy, other) === "sent";

/** The later of two revisions by the rule. */
const later = (a: Revision, b: Revision | undefined) => (beats(a, b) ? a : (b ?? a));

/** A copy of a thing waiting to be sent, as its text when it was put. */
export interface Put {
  readonly text: string;
  readonly revision: Revision;
  readonly deleted: boolean;
}

/** A commit's things, as the contract takes them, and each copy sent. */
export interface Batch {
  readonly board: string;
  readonly things: readonly string[];
  readonly sent: ReadonlyMap<string, Put>;
}

/** What failed a send, as the window says it. */
export interface Problem {
  readonly message: string;
  readonly guidance?: string | undefined;
}

/** One board's outbox and what the store is known to hold of it. */
export interface Lane {
  /** By id, a revision the store holds or holds a copy beating. It never goes back. */
  readonly known: ReadonlyMap<string, Revision>;
  /** Copies that beat what the store is known to hold, in the order put; a batch out stays here until its answer. */
  readonly waiting: ReadonlyMap<string, Put>;
  readonly sending: Batch | undefined;
  /** Why the last send failed: nothing goes until the person asks or changes something. */
  readonly failed: Problem | undefined;
  /** Things too large to keep, at the revision found so, until a copy of them fits. */
  readonly tooLarge: ReadonlyMap<string, Revision>;
}

export const emptyLane: Lane = {
  known: new Map(),
  waiting: new Map(),
  sending: undefined,
  failed: undefined,
  tooLarge: new Map(),
};

/** A place's copies of things, all it shows but the text being typed: each
 * that beats what the store is known to hold, and what waits, goes in as its
 * text now. A deletion of a thing the store never had stays out, as does a
 * thing past `THING_MAX`, named in `tooLarge`. Something new waiting ends a
 * failure: it goes again. */
export function put(lane: Lane, copies: readonly Element[]): Lane {
  let waiting: Map<string, Put> | undefined;
  const large = new Map<string, Revision>();
  for (const element of copies) {
    const { id } = element;
    const revision = revisionOf(element);
    if (!beats(revision, lane.known.get(id))) continue;
    const queued = lane.waiting.get(id);
    if (queued && !beats(revision, queued.revision)) continue;
    const deleted = element.isDeleted === true;
    if (deleted && !queued && !lane.known.has(id)) continue;
    const was = lane.tooLarge.get(id);
    if (was && !beats(revision, was)) {
      large.set(id, was);
      continue;
    }
    const text = JSON.stringify(element);
    if (codePoints(text) > THING_MAX) {
      large.set(id, revision);
      continue;
    }
    waiting ??= new Map(lane.waiting);
    waiting.delete(id);
    waiting.set(id, { text, revision, deleted });
  }
  const unchanged =
    large.size === lane.tooLarge.size &&
    [...large].every(([id, each]) => lane.tooLarge.get(id) === each);
  if (!waiting && unchanged) return lane;
  return {
    ...lane,
    waiting: waiting ?? lane.waiting,
    tooLarge: unchanged ? lane.tooLarge : large,
    failed: waiting ? undefined : lane.failed,
  };
}

/** The next batch: the first `COMMIT_MOST` waiting, removals first, so one
 * that makes room on a full board gets through; none while one is out, a
 * send failed, or nothing waits. */
export function take(lane: Lane, board: string): { lane: Lane; batch: Batch | undefined } {
  if (lane.sending || lane.failed || lane.waiting.size === 0) return { lane, batch: undefined };
  const first = [...lane.waiting].sort(([, a], [, b]) => Number(b.deleted) - Number(a.deleted));
  const sent = new Map(first.slice(0, COMMIT_MOST));
  const batch: Batch = { board, things: [...sent.values()].map((each) => each.text), sent };
  return { lane: { ...lane, sending: batch }, batch };
}

/** The person asks to send again what failed. */
export const retry = (lane: Lane): Lane => (lane.failed ? { ...lane, failed: undefined } : lane);

/** How a send ended: kept with what lost, failed with why, or cut off with
 * nothing said (the sender went). */
export type Outcome =
  | { readonly kind: "kept"; readonly lost: readonly string[] }
  | { readonly kind: "failed"; readonly problem: Problem }
  | { readonly kind: "cut" };

/** `lane` with `known` grown, and what waits less what the store holds or beats. */
function knowing(lane: Lane, known: Map<string, Revision>): Lane {
  const waiting = new Map(lane.waiting);
  for (const [id, each] of lane.waiting)
    if (!beats(each.revision, known.get(id))) waiting.delete(id);
  return { ...lane, known, waiting };
}

/** The lane once its batch is answered. Kept or lost, each copy sent is
 * known held or beaten, and leaves unless a later one was put. Failed or
 * cut: everything stays. */
export function answered(lane: Lane, batch: Batch, outcome: Outcome): Lane {
  if (lane.sending !== batch) return lane;
  if (outcome.kind === "failed") return { ...lane, sending: undefined, failed: outcome.problem };
  if (outcome.kind === "cut") return { ...lane, sending: undefined };
  const known = new Map(lane.known);
  for (const [id, each] of batch.sent) known.set(id, later(each.revision, known.get(id)));
  return knowing({ ...lane, sending: undefined, failed: undefined }, known);
}

/** The store's revisions as a state names them, now known. */
export function heard(lane: Lane, stored: ReadonlyMap<string, Revision>): Lane {
  let known: Map<string, Revision> | undefined;
  for (const [id, revision] of stored)
    if (beats(revision, (known ?? lane.known).get(id))) {
      known ??= new Map(lane.known);
      known.set(id, revision);
    }
  return known ? knowing(lane, known) : lane;
}

/** The order things lie in on a board, as the editor orders them: by index, a tie by id. */
export const boardOrder = (a: Element, b: Element) => {
  const left = a.index ?? "";
  const right = b.index ?? "";
  if (left !== right) return left < right ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/** The things of a state, and their revisions. */
export interface Stored {
  readonly things: Readonly<Record<string, string>>;
  readonly revisions: ReadonlyMap<string, Revision>;
}

/** Each stored thing's revision, by id; a text that isn't one is left out.
 * Only what differs from `last`, the state read before, is parsed. */
export function revisions(things: Stored["things"], last?: Stored): Map<string, Revision> {
  const read = new Map<string, Revision>();
  for (const [id, text] of Object.entries(things)) {
    const known = last?.things[id] === text ? last.revisions.get(id) : undefined;
    if (known) {
      read.set(id, known);
      continue;
    }
    const element = readThing(text);
    if (element?.id === id) read.set(id, revisionOf(element));
  }
  return read;
}

/** What an editor opens with: what is stored, in the board's order, with
 * each copy the board's outbox still holds in place of the stored one it beats. */
export function opening<E extends Element>(
  things: Readonly<Record<string, string>>,
  lane: Pick<Lane, "waiting">,
): E[] {
  const shown = new Map<string, E>();
  for (const [id, text] of Object.entries(things)) {
    const element = readThing<E>(text);
    if (element?.id === id) shown.set(id, element);
  }
  for (const [id, each] of lane.waiting) {
    const stored = shown.get(id);
    const element = readThing<E>(each.text);
    if (element && (!stored || beats(each.revision, revisionOf(stored)))) shown.set(id, element);
  }
  return [...shown.values()].sort(boardOrder);
}

/** One thing's text as an element, or nothing for text that isn't one. */
export function readThing<E extends Element>(text: string | undefined): E | undefined {
  try {
    const value: unknown = JSON.parse(text ?? "");
    if (
      typeof value === "object" &&
      value !== null &&
      typeof (value as Element).id === "string" &&
      typeof (value as Element).version === "number" &&
      typeof (value as Element).versionNonce === "number"
    )
      return value as E;
  } catch {
    // Text that isn't JSON is no element.
  }
  return undefined;
}

/** The person's selection as `select` takes it: in a stable order, so the
 * same selection reads the same, and its first `SELECTED_MOST`. */
export function selection(selected: Readonly<Record<string, boolean | undefined>>): string[] {
  return Object.keys(selected)
    .filter((id) => selected[id])
    .sort()
    .slice(0, SELECTED_MOST);
}

/** A string's code points, counted only where its UTF-16 length could pass the bound. */
const codePoints = (text: string) => (text.length <= THING_MAX ? text.length : [...text].length);
