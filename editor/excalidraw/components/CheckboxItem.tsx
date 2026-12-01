import clsx from "clsx";
import React from "react";

import { checkIcon } from "./icons";

import "./CheckboxItem.css";

export const CheckboxItem: React.FC<{
  checked: boolean;
  onChange: (checked: boolean, event: React.MouseEvent) => void;
  className?: string;
  children?: React.ReactNode;
}> = ({ children, checked, onChange, className }) => {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: The nested checkbox button supplies keyboard activation; this wrapper expands its pointer hit area.
    // biome-ignore lint/a11y/useKeyWithClickEvents: The nested checkbox button supplies keyboard activation; this wrapper expands its pointer hit area.
    <div
      className={clsx("Checkbox", className, { "is-checked": checked })}
      onClick={(event) => {
        onChange(!checked, event);
        (
          (event.currentTarget as HTMLDivElement).querySelector(
            ".Checkbox-box",
          ) as HTMLButtonElement
        ).focus();
      }}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: not verified: replacing this custom control may alter focus, activation, or layout. */}
      <button type="button" className="Checkbox-box" role="checkbox" aria-checked={checked}>
        {checkIcon}
      </button>
      <div className="Checkbox-label">{children}</div>
    </div>
  );
};
