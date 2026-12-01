import type { GluonProps } from "@matter/sdk/window";
import { BoardEditor } from "./BoardEditor.js";
import type { views } from "./views.js";

/** A board held elsewhere: in a pane, the same editor on it; in a preview,
 * the board to look at, with no controls and no input. */
export function HeldBoard({ id, place }: GluonProps<typeof views>) {
  return (
    <div className="draw-held" data-place={place}>
      <BoardEditor board={id} still={place === "preview"} />
    </div>
  );
}
