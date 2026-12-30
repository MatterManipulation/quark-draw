// A board small, in the hand's list: drawn from what is stored as it comes near the page's
// sight, by the editor's own export, and anew only as the list shows. No editor is mounted for it.

import { getNonDeletedElements } from "@excalidraw/element";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { exportScene } from "@excalidraw/excalidraw/scene/export";
import { useComputer, useMatterVariables, useRead } from "@matter/sdk/window";
import { useSidebar } from "@matter/ui";
import { useEffect, useRef, useState } from "react";
import { BoardScene } from "../src/service.js";
import { outbox } from "./outbox.js";
import { opening } from "./scene.js";

/** How large it is drawn, in pixels: the row's picture at a phone's density. */
const PICTURE = 168;

type Things = Readonly<Record<string, string>>;
/** Read again, a board nobody changed is the same, and its picture stays. */
const same = (a: Things, b: Things) => {
  const ids = Object.keys(a);
  return ids.length === Object.keys(b).length && ids.every((id) => a[id] === b[id]);
};

export function BoardPicture({ board }: { readonly board: string }) {
  const at = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !at.current) return;
    const watch = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setNear(true),
      { rootMargin: "50% 0px" },
    );
    watch.observe(at.current);
    return () => watch.disconnect();
  }, [near]);
  const on = useComputer()?.on ?? "";
  // Behind a board nothing is read, so a stroke there draws no picture here.
  const hidden = useSidebar().collapsed;
  const read = useRead(BoardScene.scene, near && !hidden ? { board } : undefined);
  const now = read.kind === "ready" ? read.value.things : undefined;
  const [things, setThings] = useState(now);
  if (now && now !== things && !(things && same(now, things))) setThings(now);
  const theme = useMatterVariables()["color-scheme"]?.includes("light") ? "light" : "dark";
  useEffect(() => {
    if (!things) return;
    let live = true;
    const elements = getNonDeletedElements(
      opening<OrderedExcalidrawElement>(things, outbox.lane(on, board)),
    );
    if (elements.length === 0) return void at.current?.replaceChildren();
    // A picture that can't be drawn leaves the row as it is, with its name.
    void exportScene({
      type: "canvas",
      data: { elements },
      config: { theme, canvasBackgroundColor: false, maxWidthOrHeight: PICTURE, padding: 8 },
    }).then(
      (canvas) => live && at.current?.replaceChildren(canvas),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [things, on, board, theme]);
  return <span ref={at} className="draw-picture" aria-hidden="true" />;
}
