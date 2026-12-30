// A board small, in the hand's list: drawn from what is stored while its row is in view, by the
// editor's own export, then let go, and anew only once the board changed. No editor is mounted.

import { getNonDeletedElements } from "@excalidraw/element";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { exportScene } from "@excalidraw/excalidraw/scene/export";
import { useComputer, useMatterVariables, useRead } from "@matter/sdk/window";
import { useSidebar } from "@matter/ui";
import { useEffect, useRef, useState } from "react";
import { type Board, BoardScene } from "../src/service.js";
import { outbox } from "./outbox.js";
import { opening } from "./scene.js";

/** How large it is drawn, in pixels: the row's picture at a phone's density. */
const PICTURE = 168;

export function BoardPicture({ board: { id: board, at: changed } }: { readonly board: Board }) {
  const at = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!at.current) return;
    const watch = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)?.isIntersecting ?? false),
      { rootMargin: "50% 0px" },
    );
    watch.observe(at.current);
    return () => watch.disconnect();
  }, []);
  const on = useComputer()?.on ?? "";
  const theme = useMatterVariables()["color-scheme"]?.includes("light") ? "light" : "dark";
  // Behind a board nothing is read, so a stroke there draws no picture here.
  const hidden = useSidebar().collapsed;
  const wanted = `${changed} ${theme}`;
  const [drawn, setDrawn] = useState<string>();
  const read = useRead(
    BoardScene.scene,
    near && !hidden && drawn !== wanted ? { board } : undefined,
  );
  const things = read.kind === "ready" ? read.value.things : undefined;
  useEffect(() => {
    if (!things) return;
    let live = true;
    const elements = getNonDeletedElements(
      opening<OrderedExcalidrawElement>(things, outbox.lane(on, board)),
    );
    // A picture that can't be drawn leaves the row as it is, with its name.
    void exportScene({
      type: "canvas",
      data: { elements },
      config: { theme, canvasBackgroundColor: false, maxWidthOrHeight: PICTURE, padding: 8 },
    })
      .then(
        (canvas) => live && at.current?.replaceChildren(canvas),
        () => {},
      )
      .then(() => live && setDrawn(wanted));
    return () => {
      live = false;
    };
  }, [things, on, board, theme, wanted]);
  return <span ref={at} className="draw-picture" aria-hidden="true" />;
}
