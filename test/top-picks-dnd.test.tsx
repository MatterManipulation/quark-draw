// @vitest-environment jsdom
import "./editor/setup";
import { useTopPicksDnD } from "@excalidraw/excalidraw/components/TopPicksDnD/topPicksDnD";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";

afterEach(cleanup);

test.each(["drop", "cancel", "escape"] as const)(
  "a top-pick ghost lands in editor coordinates on %s",
  async (release) => {
    const content = document.createElement("div");
    const home = new DOMRect(340, 200, 40, 60);
    function Picker() {
      const [picks, setPicks] = useState(["Red", "Blue"]);
      const dnd = useTopPicksDnD({
        enabled: true,
        picks,
        onPicksChange: setPicks,
        createGhost: () => ({ content, rect: home }),
      });
      return (
        <section className="excalidraw-container" aria-label="Editor">
          <div ref={dnd.setStripEl}>
            {picks.map((pick, index) => (
              <button
                type="button"
                key={pick}
                data-top-pick-index={index}
                onPointerDown={(event) => dnd.startPickDrag(event, index, pick)}
              >
                {pick}
              </button>
            ))}
          </div>
          <output>{picks.join(", ")}</output>
        </section>
      );
    }
    render(<Picker />);
    const root = screen.getByRole("region", { name: "Editor" });
    Object.defineProperty(root, "getBoundingClientRect", {
      value: () => new DOMRect(300, 160, 1000, 800),
    });
    Object.defineProperties(root, {
      offsetWidth: { value: 500 },
      offsetHeight: { value: 400 },
    });
    const source = screen.getByRole("button", { name: "Red" });
    const destination = screen.getByRole("button", { name: "Blue" });
    vi.spyOn(source, "getBoundingClientRect").mockReturnValue(home);
    vi.spyOn(destination, "getBoundingClientRect").mockReturnValue(new DOMRect(400, 200, 40, 60));
    const strip = source.parentElement;
    if (!strip) throw new Error("Missing strip");
    Object.defineProperty(strip, "getBoundingClientRect", {
      value: () => new DOMRect(340, 200, 100, 60),
    });
    let now = 0;
    vi.spyOn(window.performance, "now").mockImplementation(() => now);
    fireEvent.pointerDown(source, { button: 0, pointerId: 1, clientX: 360, clientY: 230 });
    now = 150;
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 420, clientY: 230 });
    const ghost = content.parentElement;
    if (!ghost) throw new Error("Drag did not activate");
    expect(root.contains(ghost)).toBe(true);
    expect(ghost.style.transform).toBe("translate(50px, 20px)");
    if (release === "drop") fireEvent.pointerUp(window, { pointerId: 1 });
    if (release === "cancel") fireEvent.pointerCancel(window, { pointerId: 1 });
    if (release === "escape") fireEvent.keyDown(window, { key: "Escape" });
    expect(ghost.style.transform).toBe(
      release === "drop" ? "translate(50px, 20px)" : "translate(20px, 20px)",
    );
    expect(ghost.style.width).toBe("20px");
    expect(ghost.style.height).toBe("30px");
    expect(screen.getByRole("status").textContent).toBe(
      release === "drop" ? "Blue, Red" : "Red, Blue",
    );
    await act(async () => new Promise((resolve) => window.setTimeout(resolve, 360)));
    expect(ghost.isConnected).toBe(false);
  },
);
