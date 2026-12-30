import {
  OnEach,
  type PlaceProps,
  useCall,
  useEverywhere,
  useLive,
  useNavigate,
  useWindowName,
} from "@matter/sdk/window";
import {
  ActionMenu,
  Button,
  Icon,
  ListState,
  ModalBackdrop,
  ModalPanel,
  ProblemNotice,
  RenameField,
  RunOn,
  relativeTime,
  SearchField,
  SidebarLayout,
  TextField,
  Tooltip,
  useActionMenu,
  useInHand,
  useNow,
  useSidebar,
  WindowDock,
} from "@matter/ui";
import { type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type Board, Boards } from "../src/service.js";
import { BoardEditor } from "./BoardEditor.js";
import { BoardPicture } from "./BoardPicture.js";
import type { BoardActs } from "./PhoneBoard.js";
import type { Problem } from "./scene.js";
import type { views } from "./views.js";

/** The window: the boards beside the one open. With no id, the newest board,
 * kept as the place so a board made elsewhere doesn't replace it. */
export function BoardsWindow({ params }: PlaceProps<typeof views, "board">) {
  // Taken here, above the list's `OnEach`: it moves this window's own place.
  const navigate = useNavigate<typeof views>();
  const boards = useLive(Boards.state, (state) => state.boards);
  const creating = useCall(Boards.create);
  const inHand = useInHand();
  const shown = params.id === undefined ? boards[0] : boards.find((b) => b.id === params.id);
  useWindowName(shown?.title);
  const newest = boards[0]?.id;
  useEffect(() => {
    if (params.id === undefined && newest !== undefined) navigate("board", { id: newest });
  }, [params.id, newest, navigate]);

  const create = async (made?: () => void) => {
    const ran = await creating.run({});
    if (!ran.ok) return;
    navigate("board", { id: ran.value.id });
    made?.();
  };
  const sidebar = (
    <BoardList
      ownBoards={boards.length}
      shown={shown?.id}
      creating={creating.busy}
      createProblem={creating.problem}
      create={create}
      show={(id) => navigate("board", { id })}
    />
  );
  return (
    <SidebarLayout sidebar={sidebar} width={220}>
      <main className="draw-main" data-hand={inHand || undefined}>
        <ListAfterDelete shown={shown?.id} />
        {shown ? (
          <OnceShown key={shown.id}>
            <OpenBoard board={shown} open={(id) => navigate("board", { id })} />
          </OnceShown>
        ) : boards.length === 0 ? (
          <ListState className="draw-state">
            No boards yet
            <Button size="sm" variant="primary" busy={creating.busy} onClick={() => create()}>
              New board
            </Button>
            {/* Which computer the board is made on, with several. */}
            <RunOn />
            <ProblemNotice problem={creating.problem} />
          </ListState>
        ) : (
          <ListState className="draw-state">
            This board was deleted.
            <Button size="sm" variant="ghost" onClick={() => navigate("board", {})}>
              Open the newest
            </Button>
          </ListState>
        )}
      </main>
    </SidebarLayout>
  );
}

/** In the hand the open board deleted, here or elsewhere, leaves the list in its place. */
function ListAfterDelete({ shown }: { shown: string | undefined }) {
  const { showList } = useSidebar();
  const had = useRef(shown);
  useEffect(() => {
    if (had.current !== undefined && shown === undefined) showList();
    had.current = shown;
  }, [shown, showList]);
  return null;
}

/** In the hand a board's editor is made once the person goes to it, not behind the list. */
function OnceShown({ children }: { children: ReactNode }) {
  const inHand = useInHand();
  const { collapsed } = useSidebar();
  const [gone, setGone] = useState(!inHand || collapsed);
  if (!gone && (!inHand || collapsed)) setGone(true);
  return gone ? children : null;
}

/** The board on show. In the hand its page's "…" has the acts its row has. */
function OpenBoard({ board, open }: { board: Board; open(id: string): void }) {
  const [naming, setNaming] = useState(false);
  const removing = useCall(Boards.remove);
  const { id } = board;
  const { run } = removing;
  const acts = useMemo(
    (): BoardActs => [
      { label: "Rename board…", icon: "edit", onSelect: () => setNaming(true) },
      {
        label: "Delete board…",
        icon: "delete",
        danger: true,
        onSelect: () => void run({ board: id }),
      },
    ],
    [id, run],
  );
  return (
    <>
      <BoardEditor board={id} open={open} acts={acts} />
      <div className="draw-said">
        {removing.problem && <ProblemNotice problem={removing.problem} />}
      </div>
      {naming && <NameSheet board={board} onClose={() => setNaming(false)} />}
    </>
  );
}

/** A board's new name, asked for in the hand. */
function NameSheet({ board, onClose }: { board: Board; onClose(): void }) {
  const renaming = useCall(Boards.rename);
  const [title, setTitle] = useState(board.title);
  return (
    <ModalBackdrop onClose={onClose}>
      <ModalPanel
        as="form"
        aria-label="Rename board"
        width="narrow"
        onSubmit={async (event) => {
          event.preventDefault();
          if ((await renaming.run({ board: board.id, title: title.trim() })).ok) onClose();
        }}
      >
        <h2>Rename board</h2>
        <TextField
          aria-label="Board name"
          autoFocus
          maxLength={120}
          value={title}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setTitle(event.target.value)}
        />
        <ProblemNotice problem={renaming.problem} />
        <div>
          <Button type="submit" variant="primary" busy={renaming.busy} disabled={!title.trim()}>
            Rename
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** A name the person gave a board, waiting for the store. */
interface Rename {
  readonly board: string;
  readonly title: string;
}

/** The sidebar: a quiet search and New board, then the boards of every
 * computer that runs Draw at this window's source, the window's own first,
 * each newest first. With one computer it is that computer's boards alone, as
 * it always was. A search finds boards by name on each. */
export function BoardList({
  ownBoards,
  shown,
  creating,
  createProblem,
  create,
  show,
}: {
  /** How many boards the window's own computer has. */
  ownBoards: number;
  shown: string | undefined;
  creating: boolean;
  createProblem: Problem | undefined;
  /** Makes a board and shows it, then calls `made`. */
  create(made?: () => void): void;
  /** Shows a board of the window's own computer in this window. */
  show(id: string): void;
}) {
  const [query, setQuery] = useState("");
  // In the hand the search and New board are in Matter's bar, and a board
  // made there is gone to.
  const inHand = useInHand();
  const { picked } = useSidebar();
  const everywhere = useEverywhere(Boards.state);
  const words = query.trim().toLocaleLowerCase();
  const matching = (boards: readonly Board[]) =>
    words ? boards.filter((b) => b.title.toLocaleLowerCase().includes(words)) : boards;
  const found = everywhere.flatMap(({ read }) =>
    read.state === "ready" ? matching(read.value.boards) : [],
  );
  // Nothing matches only once every computer has answered.
  const none =
    words !== "" && found.length === 0 && everywhere.every(({ read }) => read.state !== "reading");
  const search = (
    <SearchField
      variant="quiet"
      className="draw-search"
      label="Search"
      maxLength={120}
      value={query}
      onValue={setQuery}
    />
  );
  // A computer with no boards isn't listed in the hand, while another has some.
  const filled = everywhere.filter(
    ({ read }) => read.state !== "ready" || read.value.boards.length > 0,
  );
  return (
    <nav className="draw-sidebar" aria-label="Boards" data-hand={inHand || undefined}>
      {inHand && (
        <WindowDock
          label="Boards"
          lead={{
            label: "New board",
            icon: "add",
            busy: creating,
            onSelect: () => create(picked),
          }}
        >
          {search}
        </WindowDock>
      )}
      {!inHand && (
        <div className="draw-find">
          {search}
          {/* With no boards, the one call to make one is the page's. */}
          {ownBoards > 0 && (
            <Tooltip label="New board">
              <Button
                aria-label="New board"
                icon={<Icon name="add" />}
                busy={creating}
                onClick={() => create()}
              />
            </Tooltip>
          )}
        </div>
      )}
      {/* Which computer a new board is made on, with several. */}
      {ownBoards > 0 && <RunOn />}
      <ProblemNotice
        className="draw-sidebar-problem"
        problem={ownBoards > 0 || inHand ? createProblem : undefined}
      />
      {/* Each computer's part stays drawn whatever the search finds: it
          holds that computer's renames and deletions under way. */}
      <OnEach of={inHand && filled.length > 0 ? filled : everywhere} level={3}>
        {(computer) => (
          <ComputerBoards
            name={computer.named ? computer.name : undefined}
            boards={matching(computer.value.boards)}
            shown={computer.own ? shown : undefined}
            show={computer.own ? show : undefined}
          />
        )}
      </OnEach>
      {inHand && ownBoards === 0 && filled.length === 0 && (
        <ListState className="draw-sidebar-state">No boards yet. Add one with +.</ListState>
      )}
      {none && <ListState className="draw-sidebar-state">No board matches</ListState>}
    </nav>
  );
}

/** One computer's boards, drawn on that computer (`OnEach`): its rows'
 * names, deletions and opening all go there. Rename and delete are the
 * list's calls: a deleted row goes before its call's answer, a row the search
 * hides as it is renamed goes before its answer, and a call ends with the
 * component holding it. A name that fails says so on its board's row until
 * that board's name is saved or the person lets it go. */
function ComputerBoards({
  name,
  boards,
  shown,
  show,
}: {
  /** Its computer's name, where the list names its computers (`named`). */
  name: string | undefined;
  boards: readonly Board[];
  shown: string | undefined;
  /** The window's own navigate, for its own computer's rows; another
   * computer's open there by the kit's. */
  show: ((id: string) => void) | undefined;
}) {
  const navigate = useNavigate<typeof views>();
  const renaming = useCall(Boards.rename);
  const removing = useCall(Boards.remove);
  // Names go one at a time, in the order given: one given while another
  // waits goes after it, and replaces only a later name for the same board.
  const [renames, setRenames] = useState<readonly Rename[]>([]);
  const [failures, setFailures] = useState<ReadonlyMap<string, Problem>>(new Map());
  const failed = (board: string, problem: Problem | undefined) =>
    setFailures((now) => {
      if (now.get(board) === problem) return now;
      const next = new Map(now);
      if (problem) next.set(board, problem);
      else next.delete(board);
      return next;
    });
  const out = renames[0];
  const send = useEffectEvent(async (each: Rename) => {
    const ran = await renaming.run(each);
    setRenames((now) => now.filter((other) => other !== each));
    if (ran.ok) failed(each.board, undefined);
    else if (ran.problem) failed(each.board, ran.problem);
  });
  useEffect(() => {
    if (out) void send(out);
  }, [out]);
  const rename = (board: string, title: string) =>
    setRenames((now) => [
      ...now.filter((each, at) => at === 0 || each.board !== board),
      { board, title },
    ]);
  const { picked } = useSidebar();
  const now = useNow();
  const open = show ?? ((id: string) => navigate("board", { id }));
  return (
    <>
      <ProblemNotice className="draw-sidebar-problem" problem={removing.problem} />
      <ul className="draw-boards" aria-label={name ? `Boards on ${name}` : undefined}>
        {boards.map((board) => (
          <BoardRow
            key={board.id}
            board={board}
            naming={renames.findLast((each) => each.board === board.id)?.title}
            failure={failures.get(board.id)}
            dismiss={() => failed(board.id, undefined)}
            current={board.id === shown}
            now={now}
            open={() => {
              open(board.id);
              picked();
            }}
            rename={(title) => rename(board.id, title)}
            remove={() => void removing.run({ board: board.id })}
          />
        ))}
      </ul>
    </>
  );
}

/** A board's row. `naming` is the name the person gave it that the store
 * hasn't taken yet, shown quieter in the row's place until it has; `failure`
 * why the last name given failed, until it is dismissed. */
function BoardRow({
  board,
  naming,
  failure,
  dismiss,
  current,
  now,
  open,
  rename,
  remove,
}: {
  board: Board;
  naming: string | undefined;
  failure: Problem | undefined;
  dismiss(): void;
  current: boolean;
  now: number;
  open(): void;
  rename(title: string): void;
  remove(): void;
}) {
  const [editing, setEditing] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  /** The keyboard ended the edit, so focus returns to the row once the field goes. */
  const byKey = useRef(false);
  useEffect(() => {
    if (editing || !byKey.current) return;
    byKey.current = false;
    row.current?.focus();
  }, [editing]);
  const at = Date.parse(board.at);
  // What can be done to a board, in Matter's menu: by a right click on its
  // row, by its own button, and by the Menu key.
  const menu = useActionMenu({ disabled: editing });
  const title = naming ?? board.title;
  const inHand = useInHand();
  const count =
    board.things === 0 ? "Empty" : board.things === 1 ? "1 thing" : `${board.things} things`;
  const toRename = { label: "Rename board…", onSelect: () => setEditing(true) };
  const toDelete = { label: "Delete board…", danger: true, onSelect: remove };
  return (
    <li
      {...menu.target}
      className="draw-board"
      data-current={current || undefined}
      data-menu={menu.open || undefined}
    >
      {editing ? (
        <RenameField
          name={naming ?? board.title}
          label="Board name"
          className="draw-rename"
          onDone={(title, keyed) => {
            byKey.current = keyed;
            setEditing(false);
            if (title !== null) rename(title);
          }}
        />
      ) : (
        <button
          ref={row}
          type="button"
          className="draw-board-open"
          aria-current={current ? "page" : undefined}
          aria-busy={naming !== undefined || undefined}
          onClick={open}
          onDoubleClick={() => setEditing(true)}
        >
          {inHand &&
            (board.things > 0 ? (
              <BoardPicture board={board} />
            ) : (
              <span className="draw-picture" aria-hidden="true" />
            ))}
          <span
            className={naming === undefined ? "draw-board-title" : "draw-board-title matter-naming"}
          >
            {naming ?? board.title}
          </span>
          {inHand && <span className="draw-board-count">{count}</span>}
          {Number.isFinite(at) && (
            <time className="draw-board-at" dateTime={board.at}>
              {relativeTime(at, now)}
            </time>
          )}
        </button>
      )}
      {/* In the hand a finger held on the row opens its menu, and the open board's "…" has it. */}
      {!editing && !inHand && (
        <span className="draw-row-menu">
          <Tooltip label={`Options for ${title}`}>
            <Button
              {...menu.button}
              size="xs"
              icon={<Icon name="more" />}
              aria-label={`Options for ${title}`}
              active={menu.open}
            />
          </Tooltip>
        </span>
      )}
      <ActionMenu
        menu={menu}
        label={`Options for ${title}`}
        name={title}
        detail={count}
        // At the desk the menu is words alone.
        groups={
          inHand
            ? [[{ ...toRename, icon: "edit" }], [{ ...toDelete, icon: "delete" }]]
            : [[toRename], [toDelete]]
        }
      />
      {failure && (
        <div className="draw-board-said">
          <ProblemNotice problem={failure} />
          <Tooltip label="Dismiss">
            <Button size="xs" aria-label="Dismiss" icon={<Icon name="close" />} onClick={dismiss} />
          </Tooltip>
        </div>
      )}
    </li>
  );
}
