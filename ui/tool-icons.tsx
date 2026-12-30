// The board's tools as Matter's own glyphs are drawn (Lucide's paths, ISC).
import { IconFrame } from "@matter/ui";

const PATHS = {
  select: [
    "M12.586 12.586 19 19",
    "M3.688 3.037a.497.497 0 0 0-.651.651l6.5 15.999a.501.501 0 0 0 .947-.062l1.569-6.083a2 2 0 0 1 1.448-1.479l6.124-1.579a.5.5 0 0 0 .063-.947z",
  ],
  pen: [
    "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z",
    "m15 5 4 4",
  ],
  rectangle: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"],
  ellipse: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z"],
  diamond: [
    "M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41l-7.59-7.59a2.41 2.41 0 0 0-3.41 0z",
  ],
  arrow: ["M7 7h10v10", "M7 17 17 7"],
  line: ["M5 19 19 5"],
  note: ["M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8z", "M15 3v4a2 2 0 0 0 2 2h4"],
  frame: ["M22 6H2", "M22 18H2", "M6 2v20", "M18 2v20"],
  text: ["M12 4v16", "M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2", "M9 20h6"],
  eraser: [
    "M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21",
    "m5.082 11.09 8.828 8.828",
  ],
} as const;

export type ToolGlyph = keyof typeof PATHS;

export function ToolIcon({ name }: { readonly name: ToolGlyph }) {
  return (
    <IconFrame className="draw-tool-icon">
      {PATHS[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </IconFrame>
  );
}
