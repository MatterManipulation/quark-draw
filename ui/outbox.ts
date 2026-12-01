// What people finish on boards and haven't yet reached the board's computer,
// kept for the life of the page rather than any editor's: a place puts in it
// the copies of things that beat what the store is known to hold, with its
// computer's lasting call (`useLastingCall`), and the queue sends one batch
// at a time per computer, as copies arrive and as a send answers. Switching
// boards, closing a window or a held board going loses nothing unsent. What
// lives here is lost only with the page itself (a phone that ends the page),
// or with its board.
//
// It is kept by the computer's `on` (`useComputer`: its installation of
// Draw, for the page's life), then by board: a board of another computer, of
// the same ID or not, never takes or gives a copy here. Each computer has its
// own batch out (one slow or away holds no other's) and its own list of
// boards (one's list never ends another's lanes). The lasting call is the
// same function for the page's life for that `on`: the queue keeps the one
// an editor gave, so a batch that waits goes though no editor is drawn.
//
// The kit waits for the computer and its run: a send made while it is away
// goes when it is back. An answer is the store's (done, or the board's own
// failure, said on the board with Try saving again); `notRun` (it surely
// didn't run, and waiting won't change that) is said the same way; `unknown`
// (it may have run) is sent again, once: a batch sent twice is safe, as the
// store keeps each thing by its version and nonce and a copy it already holds
// changes nothing. Unknown again, it is said, so a failure that repeats is
// never sent in a loop.
import type { Lasted } from "@matter/sdk/window";
import {
  answered,
  type Batch,
  type Element,
  emptyLane,
  heard,
  type Lane,
  type Outcome,
  put,
  type Revision,
  retry,
  take,
} from "./scene.js";

/** A computer's commit, as `useLastingCall(BoardScene.commit)` gives it. */
type Commit = (input: {
  board: string;
  things: readonly string[];
}) => Promise<
  Lasted<
    { readonly lost: readonly string[] },
    { readonly message: string; readonly guidance?: string | undefined }
  >
>;

/** One computer's boards as this page holds them. */
interface Computer {
  readonly lanes: Map<string, Lane>;
  /** Its one batch out. */
  out: Batch | undefined;
  /** Its boards as its list last named them, once one has. */
  listed: ReadonlySet<string> | undefined;
  /** Its commit, the same for the page's life. */
  commit: Commit | undefined;
  /** The batch out was answered `unknown` and is going again. */
  again: boolean;
}

const computers = new Map<string, Computer>();
const listeners = new Set<() => void>();
/** By computer and board, how many places show it. */
const shown = new Map<string, number>();
let changes = 0;

const key = (on: string, board: string) => `${on} ${board}`;

const computerOf = (on: string): Computer => {
  const found = computers.get(on);
  if (found) return found;
  const made: Computer = {
    lanes: new Map(),
    out: undefined,
    listed: undefined,
    commit: undefined,
    again: false,
  };
  computers.set(on, made);
  return made;
};

const laneOf = (on: string, board: string) => computers.get(on)?.lanes.get(board) ?? emptyLane;

const idle = (lane: Lane) =>
  lane.waiting.size === 0 && !lane.sending && !lane.failed && lane.tooLarge.size === 0;

function notify() {
  changes++;
  for (const listener of listeners) listener();
}

/** A board's lane is kept while a place shows it or it holds anything unsent. */
function set(on: string, board: string, lane: Lane) {
  const { lanes } = computerOf(on);
  const kept = shown.has(key(on, board)) || !idle(lane) ? lane : undefined;
  if (lanes.get(board) === kept) return;
  if (kept) lanes.set(board, kept);
  else lanes.delete(board);
  notify();
}

/** Sends the computer's next batch, unless one is out. Boards take turns:
 * one that sent goes last. */
function pump(on: string) {
  const computer = computers.get(on);
  if (!computer || computer.out || !computer.commit) return;
  for (const [board, lane] of computer.lanes) {
    const next = take(lane, board);
    if (!next.batch) continue;
    const batch = next.batch;
    computer.out = batch;
    computer.lanes.delete(board);
    set(on, board, next.lane);
    void computer.commit({ board, things: batch.things }).then((ran) => answer(on, batch, ran));
    return;
  }
}

/** A batch's answer. One for a board gone since frees the next batch and
 * changes nothing else. */
function answer(on: string, batch: Batch, ran: Awaited<ReturnType<Commit>>) {
  const computer = computers.get(on);
  if (!computer || computer.out !== batch) return;
  computer.out = undefined;
  // Unknown the first time: sent again, which is safe. Unknown again: said.
  const again = ran.outcome === "unknown" && !computer.again;
  computer.again = again;
  const outcome: Outcome =
    ran.outcome === "answered" && ran.ok
      ? { kind: "kept", lost: ran.value.lost }
      : again
        ? { kind: "cut" }
        : {
            kind: "failed",
            problem: { message: ran.problem.message, guidance: ran.problem.guidance },
          };
  const lane = computer.lanes.get(batch.board);
  if (lane) set(on, batch.board, answered(lane, batch, outcome));
  else notify();
  pump(on);
}

export const outbox = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Moves with every change of any board. */
  changes: () => changes,
  /** One board's lane, the same object until it changes. */
  lane: laneOf,

  /** A place's copies of `board`'s things on computer `on`, with its commit:
   * those that beat what the store is known to hold wait to be sent. */
  put(on: string, board: string, copies: readonly Element[], commit: Commit) {
    set(on, board, put(laneOf(on, board), copies));
    computerOf(on).commit = commit;
    pump(on);
  },
  /** The person asks to send what failed again. */
  retry(on: string, board: string) {
    set(on, board, retry(laneOf(on, board)));
    pump(on);
  },
  /** The store's revisions of `board`, from a state a place read. */
  saw(on: string, board: string, stored: ReadonlyMap<string, Revision>) {
    set(on, board, heard(laneOf(on, board), stored));
  },
  /** A place shows `board` until the returned call. */
  show(on: string, board: string) {
    const at = key(on, board);
    shown.set(at, (shown.get(at) ?? 0) + 1);
    return () => {
      const count = (shown.get(at) ?? 1) - 1;
      if (count > 0) return void shown.set(at, count);
      shown.delete(at);
      set(on, board, laneOf(on, board));
    };
  },
  /** The computer's boards there are: a board listed before and not now goes. */
  listed(on: string, ids: readonly string[]) {
    const computer = computerOf(on);
    const now = new Set(ids);
    let gone = false;
    for (const id of computer.listed ?? [])
      if (!now.has(id) && computer.lanes.delete(id)) gone = true;
    computer.listed = now;
    if (gone) notify();
  },
  /** A fresh page: tests start each from it. */
  reset() {
    computers.clear();
    shown.clear();
    touched.clear();
    changes++;
  },
};

/** By computer and board, the place last touched and the selection last
 * published from it (`key`), or null when it has published none since. */
const touched = new Map<string, { readonly place: object; readonly key: string | null }>();

/** One board has one selection, the one of the place last touched. Its
 * board is named with its computer (`${on} ${board}`). */
export const selections = {
  /** The person pressed in `place`: its next selection is the board's,
   * changed or not, unless it already was the place last touched. */
  touch(board: string, place: object) {
    if (touched.get(board)?.place !== place) touched.set(board, { place, key: null });
  },
  /** Whether `place`'s selection is to be published: it is the place last
   * touched, and this selection isn't the one it last published. */
  publishes(board: string, place: object, ids: readonly string[]): boolean {
    const key = ids.join(" ");
    const last = touched.get(board);
    if (last?.place !== place || last.key === key) return false;
    touched.set(board, { place, key });
    return true;
  },
  /** `place` went: it publishes nothing, and no place is the last touched. */
  gone(board: string, place: object) {
    if (touched.get(board)?.place === place) touched.delete(board);
  },
};
