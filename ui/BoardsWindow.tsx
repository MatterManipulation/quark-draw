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
  ProblemNotice,
  RenameField,
  RunOn,
  relativeTime,
  SearchField,
  SidebarLayout,
  Tooltip,
  useActionMenu,
  useNow,
  useSidebar,
} from "@matter/ui";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type Board, Boards } from "../src/service.js";
import { BoardEditor } from "./BoardEditor.js";
import type { Problem } from "./scene.js";
import type { views } from "./views.js";

/** The window: the boards beside the one open. With no id, the newest board,
 * kept as the place so a board made elsewhere doesn't replace it. */
export function BoardsWindow({ params }: PlaceProps<typeof views, "board">) {
  // Taken here, above the list's `OnEach`: it moves this window's own place.
  const navigate = useNavigate<typeof views>();
  const boards = useLive(Boards.state, (state) => state.boards);
  const creating = useCall(Boards.create);
  const shown = params.id === undefined ? boards[0] : boards.find((b) => b.id === params.id);
  useWindowName(shown?.title);
  const newest = boards[0]?.id;
  useEffect(() => {
    if (params.id === undefined && newest !== undefined) navigate("board", { id: newest });
  }, [params.id, newest, navigate]);

  const create = async () => {
    const made = await creating.run({});
    if (made.ok) navigate("board", { id: made.value.id });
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
      <main className="draw-main">
        {shown ? (
          <BoardEditor board={shown.id} open={(id) => navigate("board", { id })} />
        ) : boards.length === 0 ? (
          <ListState className="draw-state">
            No boards yet
            <Button size="sm" variant="primary" busy={creating.busy} onClick={create}>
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
  create(): void;
  /** Shows a board of the window's own computer in this window. */
  show(id: string): void;
}) {
  const [query, setQuery] = useState("");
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
  return (
    <nav className="draw-sidebar" aria-label="Boards">
      <div className="draw-find">
        <SearchField
          variant="quiet"
          className="draw-search"
          label="Search"
          maxLength={120}
          value={query}
          onValue={setQuery}
        />
        {/* With no boards, the one call to make one is the page's. */}
        {ownBoards > 0 && (
          <Tooltip label="New board">
            <Button
              aria-label="New board"
              icon={<Icon name="add" />}
              busy={creating}
              onClick={create}
            />
          </Tooltip>
        )}
      </div>
      {/* Which computer a new board is made on, with several. */}
      {ownBoards > 0 && <RunOn />}
      <ProblemNotice
        className="draw-sidebar-problem"
        problem={ownBoards > 0 ? createProblem : undefined}
      />
      {/* Each computer's part stays drawn whatever the search finds: it
          holds that computer's renames and deletions under way. */}
      <OnEach of={everywhere} level={3}>
        {(computer) => (
          <ComputerBoards
            name={computer.named ? computer.name : undefined}
            boards={matching(computer.value.boards)}
            shown={computer.own ? shown : undefined}
            show={computer.own ? show : undefined}
          />
        )}
      </OnEach>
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
          <span
            className={naming === undefined ? "draw-board-title" : "draw-board-title matter-naming"}
          >
            {naming ?? board.title}
          </span>
          {Number.isFinite(at) && (
            <time className="draw-board-at" dateTime={board.at}>
              {relativeTime(at, now)}
            </time>
          )}
        </button>
      )}
      {!editing && (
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
        groups={[
          [{ label: "Rename board…", onSelect: () => setEditing(true) }],
          [{ label: "Delete board…", danger: true, onSelect: remove }],
        ]}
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
