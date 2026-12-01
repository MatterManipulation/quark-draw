// What Matter's page does for the backend, which has no fonts or canvas:
// text measured in the board's real fonts, as the editor measures what a
// person types, and a picture of a region of a board, as the editor exports
// one. The Controller (`./Controller.tsx`) answers each ask with these.
import { COLOR_PALETTE } from "@excalidraw/common";
import { getLineWidth } from "@excalidraw/element";
import type { FontString } from "@excalidraw/element/types";
import { exportScene, restoreElements } from "@excalidraw/excalidraw";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { Fonts } from "@excalidraw/excalidraw/fonts";
import type { Measure, Picture } from "../src/service.js";

/** Each text's width in its font, once the font's faces for it have loaded. */
export async function measure(fonts: Measure["fonts"]): Promise<number[][]> {
  // Puts the editor's font faces in the page's font set, loading none yet.
  await Fonts.loadElementsFonts([]);
  await Promise.all(fonts.map(({ font, texts }) => document.fonts.load(font, texts.join(""))));
  return fonts.map(({ font, texts }) =>
    texts.map((text) => getLineWidth(text, font as FontString)),
  );
}

/** The things in the picture's region, drawn on the palette's white at its
 * scale, as a base64 PNG. */
export async function draw(picture: Picture): Promise<string> {
  const elements = restoreElements(
    picture.things.map((text) => JSON.parse(text)),
    null,
  ).filter((element): element is NonDeletedExcalidrawElement => !element.isDeleted);
  const { x, y, w, h } = picture.region;
  const png = await exportScene({
    type: "png",
    data: { elements, appState: { viewBackgroundColor: COLOR_PALETTE.white } },
    config: { x, y, width: w, height: h, scale: picture.scale, padding: 0, theme: "light" },
  });
  return base64(png);
}

async function base64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
}
