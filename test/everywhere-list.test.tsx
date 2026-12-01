// @vitest-environment jsdom
// The boards' list across two computers that run Draw at one source, as a
// window of the Mac's reads them: each computer's boards, whose IDs are the
// same on both, are listed under its name and opened and deleted where they live.
import { testPeers, testWindowPort } from "@matter/testing";
import { act, Suspense } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Board, Boards } from "../src/service.js";
import { BoardList } from "../ui/BoardsWindow.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const board = (id: string, title: string): Board => ({
  id,
  title,
  at: "2026-11-21T09:00:00.000Z",
  things: 1,
});

/** One computer's Draw, holding `boards`. */
function computer(boards: readonly Board[]) {
  const run = testWindowPort();
  run.set(Boards.state, { boards });
  return run;
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

/** The Mac's window showing its board `plans`, the Tower reached. */
async function listOn(mac: ReturnType<typeof computer>, tower: ReturnType<typeof computer>) {
  const peers = testPeers([
    { name: "mac", port: mac },
    { name: "tower", port: tower },
  ]);
  const shown: string[] = [];
  const win = peers.window(
    <Suspense>
      <BoardList
        ownBoards={1}
        shown="plans"
        creating={false}
        createProblem={undefined}
        create={() => {}}
        show={(id) => void shown.push(id)}
      />
    </Suspense>,
    { at: { view: "board", params: { id: "plans" } } },
  );
  await act(async () => root.render(win.element));
  await act(async () => {});
  return { peers, win, shown };
}

const rows = (on: string) =>
  [...host.querySelectorAll(`ul[aria-label="Boards on ${on}"] .draw-board-title`)].map(
    (title) => title.textContent,
  );
const rowOf = (on: string, title: string) =>
  [...host.querySelectorAll<HTMLElement>(`ul[aria-label="Boards on ${on}"] .draw-board`)].find(
    (row) => row.querySelector(".draw-board-title")?.textContent === title,
  );
const press = (element: Element | null | undefined) =>
  act(async () => (element as HTMLElement | undefined)?.click());

test("each computer's boards are listed under its name, the window's own first, the same ID on both its own row", async () => {
  await listOn(
    computer([board("plans", "Mac plans")]),
    computer([board("plans", "Tower plans"), board("logs", "Tower logs")]),
  );
  expect(
    [...host.querySelectorAll(".matter-computer-name")].map((head) => head.textContent),
  ).toEqual(["mac", "tower"]);
  expect(rows("mac")).toEqual(["Mac plans"]);
  expect(rows("tower")).toEqual(["Tower plans", "Tower logs"]);
  // Only the window's own board is the one shown, though the Tower's has its ID.
  expect(
    [...host.querySelectorAll('[aria-current="page"]')].map((each) => each.textContent),
  ).toEqual([expect.stringContaining("Mac plans")]);
});

test("a row opens on its own computer: the window's own by the window's navigate, another's by the kit's", async () => {
  const { win, shown } = await listOn(
    computer([board("plans", "Mac plans")]),
    computer([board("logs", "Tower logs")]),
  );
  await press(rowOf("tower", "Tower logs")?.querySelector(".draw-board-open"));
  expect(win.navigationRequests).toEqual([
    { on: "tower", how: "navigate", view: "board", params: { id: "logs" } },
  ]);
  expect(shown).toEqual([]);
  await press(rowOf("mac", "Mac plans")?.querySelector(".draw-board-open"));
  expect(shown).toEqual(["plans"]);
});

test("deleting another computer's board asks that computer alone", async () => {
  const mac = computer([board("plans", "Mac plans")]);
  const tower = computer([board("plans", "Tower plans")]);
  await listOn(mac, tower);
  await press(rowOf("tower", "Tower plans")?.querySelector('button[aria-label^="Options"]'));
  await press(
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
      item.textContent?.startsWith("Delete board"),
    ),
  );
  expect(tower.calls.map(({ member, input }) => [member, input])).toEqual([
    ["remove", { board: "plans" }],
  ]);
  expect(mac.calls).toEqual([]);
});

test("a search finds boards by name on every computer, and says once when none matches", async () => {
  await listOn(computer([board("plans", "Mac plans")]), computer([board("logs", "Tower logs")]));
  const field = host.querySelector<HTMLInputElement>("input[type=search]");
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text);
      field?.dispatchEvent(new Event("input", { bubbles: true }));
    });
  await type("logs");
  expect([rows("mac"), rows("tower")]).toEqual([[], ["Tower logs"]]);
  await type("nothing");
  expect(host.textContent).toContain("No board matches");
});

/** Types `text` into the list's search. */
const search = (text: string) =>
  act(async () => {
    const field = host.querySelector<HTMLInputElement>("input[type=search]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text);
    field?.dispatchEvent(new Event("input", { bubbles: true }));
  });

test("while a computer still reads, a search finding nothing elsewhere doesn't say no board matches", async () => {
  // The Tower's state hasn't come yet.
  await listOn(computer([board("plans", "Mac plans")]), testWindowPort());
  await search("logs");
  expect(host.textContent).not.toContain("No board matches");
});

test("a computer that couldn't be read says why during a search too", async () => {
  const tower = testWindowPort();
  tower.lose(Boards.state, { code: "QUARK_STOPPED", message: "Draw isn't running on tower." });
  await listOn(computer([board("plans", "Mac plans")]), tower);
  await search("logs");
  expect(host.textContent).toContain("Draw isn't running on tower.");
  expect(host.textContent).toContain("No board matches");
});

test("a rename on another computer goes to it alone, and a search finding nothing doesn't cut it off", async () => {
  const mac = computer([board("plans", "Mac plans")]);
  const tower = computer([board("logs", "Tower logs")]);
  const release = tower.hold(Boards.rename);
  await listOn(mac, tower);
  await press(rowOf("tower", "Tower logs")?.querySelector('button[aria-label^="Options"]'));
  await press(
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
      item.textContent?.startsWith("Rename board"),
    ),
  );
  const field = host.querySelector<HTMLInputElement>('input[aria-label="Board name"]');
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      field,
      "Tower notes",
    );
    field?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    field?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(tower.calls.map(({ member, input }) => [member, input])).toEqual([
    ["rename", { board: "logs", title: "Tower notes" }],
  ]);
  expect(mac.calls).toEqual([]);
  // The name given shows, quieter, until the Tower takes it, through a
  // search that finds nothing and back.
  await search("nothing");
  await search("");
  expect(rows("tower")).toEqual(["Tower notes"]);
  await act(async () => release());
});
