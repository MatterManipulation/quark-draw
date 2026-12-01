// One live item's tile, made one way wherever it is made: by the window when
// a person adds an item, by `add` when an agent does. So a tile an agent made
// and one a person made can't differ.
import { newElementWith, newEmbeddableElement } from "@excalidraw/element";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { Radians } from "@excalidraw/math";
import type { GluonRef } from "@matter/sdk";
import { holding, type Spot } from "./live-items.js";

/** `gluon`'s tile at `spot`: the editor's embed, see-through and unturned,
 * holding Matter's reference as it was given. With `before`, the tile the
 * item had when it was on the board earlier, it is that tile put back, so no
 * undo brings back a second one. */
export const tileFor = (
  gluon: GluonRef,
  spot: Spot,
  before?: ExcalidrawElement,
): ExcalidrawElement =>
  before
    ? newElementWith(before, {
        ...spot,
        isDeleted: false,
        angle: 0 as Radians,
        frameId: null,
        boundElements: null,
        customData: holding(before.customData, gluon),
      })
    : newEmbeddableElement({
        type: "embeddable",
        ...spot,
        strokeColor: "transparent",
        backgroundColor: "transparent",
        roughness: 0,
        roundness: null,
        customData: holding(undefined, gluon),
      });
