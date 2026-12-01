// @vitest-environment jsdom
// Under a finger, at a phone's size: the editor's narrow toolbar keeps seven
// tools in sight at 40 px and moves Arrow, then Text, into More tools; the
// board's menu leaves out Keyboard shortcuts where nothing hovers; the
// Library's search takes no focus. With a mouse, each is as it always was.
import "./editor/setup";
import { Excalidraw } from "@excalidraw/excalidraw";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { BoardMenu } from "../ui/BoardEditor.js";
import { box } from "./editor/fixtures";
import { mountEditor } from "./editor/harness";

/** The page as a device answers it: which media queries match. */
const device = (matching: readonly string[]) => {
  window.matchMedia = (media) => ({
    matches: matching.includes(media),
    media,
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent: () => true,
  });
};
const FINGER = ["(pointer: coarse)", "(hover: none)"];
const MOUSE: readonly string[] = [];

/** A phone's editor, 360 by 780, whose narrow toolbar has `room` px for its tools. */
const phoneSized = (room: number) =>
  vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLDivElement,
  ) {
    return this.classList.contains("mobile-toolbar")
      ? new DOMRect(0, 0, room, 40)
      : new DOMRect(0, 0, 360, 780);
  });

beforeEach(() => device(MOUSE));

/** The editor takes its form from its size as it is resized (a ResizeObserver
 * in a browser, stubbed here). */
const resized = () => act(async () => window.dispatchEvent(new Event("resize")));

/** What the narrow toolbar shows, and what its More tools holds once opened. */
async function toolbar() {
  await resized();
  await waitFor(() => {
    if (!document.querySelector(".mobile-toolbar")) throw new Error("No narrow toolbar");
  });
  const shown = {
    arrow: screen.queryByTestId("toolbar-arrow") !== null,
    text: screen.queryByTestId("toolbar-text") !== null,
  };
  await act(async () =>
    fireEvent.click(
      document.querySelector(".App-toolbar__extra-tools-trigger--mobile") as HTMLElement,
    ),
  );
  const more = [...document.querySelectorAll(".App-toolbar__extra-tools-dropdown [data-testid]")]
    .map((item) => item.getAttribute("data-testid"))
    .filter((id) => id === "toolbar-arrow" || id === "toolbar-line" || id === "toolbar-text");
  return { shown, more };
}

test("under a finger, at a phone's width, Arrow and Text are in More tools, Line beside Arrow", async () => {
  device(FINGER);
  phoneSized(320);
  await mountEditor();
  expect(await toolbar()).toEqual({
    shown: { arrow: false, text: false },
    more: ["toolbar-arrow", "toolbar-line", "toolbar-text"],
  });
});

test("under a finger, with room for one more at 40, Arrow comes back first, Text still in More tools", async () => {
  device(FINGER);
  // Seven at 40 with their gaps take 304; each more takes 44.
  phoneSized(348);
  await mountEditor();
  expect((await toolbar()).shown).toEqual({ arrow: true, text: false });
});

test("with a mouse, at the same width, the toolbar is as it was: its tools 36 wide, Arrow and Text in sight", async () => {
  phoneSized(320);
  await mountEditor();
  expect(await toolbar()).toEqual({ shown: { arrow: true, text: true }, more: [] });
});

/** The editor with the board's menu, opened. */
async function boardMenu() {
  render(
    <Excalidraw>
      <BoardMenu />
    </Excalidraw>,
  );
  await waitFor(() => {
    if (!screen.queryByText("Drawing board")) throw new Error("The editor has not opened");
  });
  await act(async () => fireEvent.click(screen.getByTestId("main-menu-trigger")));
  return [...document.querySelectorAll(".dropdown-menu-item .dropdown-menu-item__text")].map(
    (item) => item.textContent?.trim(),
  );
}

test("where nothing hovers, the board's menu offers no keyboard shortcuts", async () => {
  device(FINGER);
  expect(await boardMenu()).toEqual(["Export image...", "Clear the board"]);
});

test("with a mouse, the board's menu offers keyboard shortcuts as before", async () => {
  expect(await boardMenu()).toEqual(["Export image...", "Keyboard shortcuts", "Clear the board"]);
});

/** Opens the Library, holding one item so it shows its search, and answers
 * whether that search took the focus. */
async function librarySearchFocused() {
  const { api } = await mountEditor([box()]);
  await act(async () => {
    await api.updateLibrary({
      libraryItems: [{ id: "kept", status: "unpublished", elements: [box()], created: 1 }],
    });
  });
  await act(async () =>
    fireEvent.click(document.querySelector("button.sidebar-trigger__label-element") as HTMLElement),
  );
  await waitFor(() => {
    if (!document.querySelector(".library-menu-items-container")) throw new Error("No library");
  });
  // Its focus waits for a frame.
  for (const _ of [1, 2])
    await act(() => new Promise((done) => requestAnimationFrame(() => done(undefined))));
  const search = document.querySelector(".sidebar input");
  if (!search) throw new Error("No search in the library");
  return document.activeElement === search;
}

test("under a finger, the Library opens with no focus in its search, so no keyboard rises", async () => {
  device(FINGER);
  expect(await librarySearchFocused()).toBe(false);
});

test("with a mouse, the Library opens with the focus in its search, as before", async () => {
  expect(await librarySearchFocused()).toBe(true);
});

/** The narrow toolbar's strip as drawn: the tools in sight, each with its
 * width, the gaps between them included. A real strip is 4 px apart. */
async function stripAt(room: number) {
  device(FINGER);
  phoneSized(room);
  render(
    <Excalidraw
      // The host's own tool at the toolbar's end, as Draw's Add from a quark.
      renderToolbarEnd={() => (
        <button type="button" className="ToolIcon" data-testid="host-tool">
          +
        </button>
      )}
    />,
  );
  await waitFor(() => {
    if (!screen.queryByText("Drawing board")) throw new Error("The editor has not opened");
  });
  await resized();
  await waitFor(() => {
    if (!document.querySelector(".mobile-toolbar")) throw new Error("No narrow toolbar");
  });
  const inSight = [...(document.querySelector(".mobile-toolbar")?.children ?? [])];
  await act(async () =>
    fireEvent.click(
      document.querySelector(".App-toolbar__extra-tools-trigger--mobile") as HTMLElement,
    ),
  );
  const more = [...document.querySelectorAll(".App-toolbar__extra-tools-dropdown [data-testid]")]
    .map((item) => item.getAttribute("data-testid"))
    .filter((id) => id === "toolbar-hand" || id === "toolbar-arrow");
  return {
    targets: inSight.length,
    needs: inSight.length * 40 + (inSight.length - 1) * 4,
    host: screen.queryByTestId("host-tool") !== null,
    more,
  };
}

test("under a finger, at a 320 px phone's strip (284 px), the targets in sight fit it: Hand goes into More tools", async () => {
  // `test/finger-strip.test.ts` measures the strip each editor width gives.
  const strip = await stripAt(284);
  expect(strip.needs).toBeLessThanOrEqual(284);
  expect(strip).toMatchObject({ targets: 6, host: true, more: ["toolbar-hand", "toolbar-arrow"] });
});

test("under a finger, at a 360 px phone's strip (324 px), seven are in sight, Hand among them", async () => {
  const strip = await stripAt(324);
  expect(strip.needs).toBeLessThanOrEqual(324);
  expect(strip).toMatchObject({ targets: 7, host: true, more: ["toolbar-arrow"] });
});

test("on a phone lying down, More tools' list keeps clear of the Library button, scrolling in the room under it", async () => {
  device(FINGER);
  // 800 by 360: the Library button's plate ends 48 px down, the More tools
  // button stands 300 to 340 px down.
  const lying = function (this: HTMLElement) {
    if (this.classList.contains("mobile-toolbar")) return new DOMRect(100, 296, 600, 48);
    if (this.classList.contains("sidebar-trigger")) return new DOMRect(744, 8, 40, 40);
    if (this.classList.contains("main-menu-trigger")) return new DOMRect(8, 8, 40, 40);
    if (this.classList.contains("App-toolbar__extra-tools-trigger--mobile"))
      return new DOMRect(600, 300, 40, 40);
    return new DOMRect(0, 0, 800, 360);
  };
  vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockImplementation(lying);
  vi.spyOn(HTMLButtonElement.prototype, "getBoundingClientRect").mockImplementation(lying);
  // The page and the editor's box 800 by 360 inside, as the list's placing reads them.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(360);
  render(<Excalidraw>{null}</Excalidraw>);
  await waitFor(() => {
    if (!screen.queryByText("Drawing board")) throw new Error("The editor has not opened");
  });
  await resized();
  await waitFor(() => {
    if (!document.querySelector(".mobile-toolbar")) throw new Error("No narrow toolbar");
  });
  await act(async () =>
    fireEvent.click(
      document.querySelector(".App-toolbar__extra-tools-trigger--mobile") as HTMLElement,
    ),
  );
  let room = Number.NaN;
  await waitFor(() => {
    const wrapper = document.querySelector<HTMLElement>("[data-radix-popper-content-wrapper]");
    room = Number.parseFloat(
      wrapper?.style.getPropertyValue("--radix-popper-available-height") ?? "",
    );
    if (Number.isNaN(room)) throw new Error("The list isn't placed");
  });
  // Above the button, less its 8 px gap, less the Library button's 48 and 8 more.
  expect(room).toBe(300 - 8 - 48 - 8);
});
