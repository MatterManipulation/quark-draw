import { applyDarkModeFilter, THEME } from "@excalidraw/common";
import type { Theme } from "@excalidraw/element/types";
import clsx from "clsx";
import { useEffect, useRef } from "react";

import { useAtom } from "../../editor-jotai";
import { activeColorPickerSectionAtom, getSwatchName } from "./colorPickerUtils";
import { useColorPickerDnD } from "./colorTopPicksDnD";
import HotkeyLabel from "./HotkeyLabel";

interface CustomColorListProps {
  theme: Theme;
  colors: string[];
  color: string | null;
  onChange: (color: string) => void;
  label: string;
}

export const CustomColorList = ({
  theme,
  colors,
  color,
  onChange,
  label,
}: CustomColorListProps) => {
  const [activeColorPickerSection, setActiveColorPickerSection] = useAtom(
    activeColorPickerSectionAtom,
  );
  const dnd = useColorPickerDnD();

  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (btnRef.current) {
      btnRef.current.focus();
    }
  }, [color, activeColorPickerSection]);

  return (
    <div className="color-picker-content--default">
      {colors.map((c, i) => {
        const displayColor = applyDarkModeFilter(c, theme === THEME.DARK);
        return (
          <button
            ref={color === c ? btnRef : undefined}
            tabIndex={-1}
            type="button"
            className={clsx("color-picker__button color-picker__button--large has-outline", {
              active: color === c,
              "is-transparent": c === "transparent" || !c,
            })}
            onClick={() => {
              onChange(c);
              setActiveColorPickerSection("custom");
            }}
            onPointerDown={dnd ? (event) => dnd.startSourceDrag(event, c) : undefined}
            data-tooltip={`${label}: ${getSwatchName(c)}`}
            aria-label={`${label}: ${getSwatchName(c)}`}
            style={{ "--swatch-color": displayColor }}
            // biome-ignore lint/suspicious/noArrayIndexKey: Palette slots keep their position and focus when their displayed color changes.
            key={i}
          >
            <div className="color-picker__button-outline" />
            <HotkeyLabel color={displayColor} keyLabel={i + 1} />
          </button>
        );
      })}
    </div>
  );
};
