import { useCall, useLive } from "@matter/sdk/window";
import { Suspense, useEffect, useEffectEvent } from "react";
import { type Measure, Page, type Picture } from "../src/service.js";
import { draw, measure } from "./pageAsks.js";

/** The computer's own window's work: what the backend asks of the page (a
 * text's width, a picture of a board), each ask answered once. Matter mounts
 * it only in its own window of its computer, never in a browser or for
 * another computer's run, so it keeps nothing a page made: what people draw
 * goes by the outbox's own sends (`ui/outbox.ts`). */
export function Controller() {
  return (
    <Suspense fallback={null}>
      <Asked />
    </Suspense>
  );
}

/** What the backend waits on the page for: each ask answered once, by its
 * own call. One that goes before it is answered (its time ran out) stops. */
function Asked() {
  const { measures, pictures } = useLive(Page.asks);
  return (
    <>
      {measures.map((ask) => (
        <Answer key={ask.id} ask={ask} work={() => measure(ask.fonts)} kind="measure" />
      ))}
      {pictures.map((ask) => (
        <Answer key={ask.id} ask={ask} work={() => draw(ask)} kind="picture" />
      ))}
    </>
  );
}

type Asking =
  | { kind: "measure"; ask: Measure; work: () => Promise<number[][]> }
  | { kind: "picture"; ask: Picture; work: () => Promise<string> };

function Answer(props: Asking) {
  const measured = useCall(Page.measured);
  const drew = useCall(Page.drew);
  const failed = useCall(Page.failed);
  const run = useEffectEvent((signal: AbortSignal) => {
    const id = props.ask.id;
    const done =
      props.kind === "measure"
        ? props.work().then((widths) => {
            if (!signal.aborted) void measured.run({ ask: id, widths });
          })
        : props.work().then((png) => {
            if (!signal.aborted) void drew.run({ ask: id, png });
          });
    done.catch((error: unknown) => {
      if (!signal.aborted)
        void failed.run({
          ask: id,
          message: error instanceof Error ? error.message : String(error),
        });
    });
  });
  useEffect(() => {
    const stop = new AbortController();
    run(stop.signal);
    return () => stop.abort();
  }, []);
  return null;
}
