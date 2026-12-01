import { KEYS } from "@excalidraw/common";
import clsx from "clsx";
import { useMemo } from "react";
import { createPortal } from "react-dom";

import { useCreatePortalContainer } from "../hooks/useCreatePortalContainer";

import "./Modal.css";

import type { AppState } from "../types";

export const Modal: React.FC<{
  className?: string;
  children: React.ReactNode;
  maxWidth?: number;
  onCloseRequest(): void;
  labelledBy: string;
  theme?: AppState["theme"];
  closeOnClickOutside?: boolean;
}> = (props) => {
  const { closeOnClickOutside = true } = props;
  const modalRoot = useCreatePortalContainer({
    className: "excalidraw-modal-container",
  });

  const animationsDisabled = useMemo(
    () => modalRoot?.parentElement?.classList.contains("excalidraw-animations-disabled") ?? false,
    [modalRoot],
  );

  if (!modalRoot) {
    return null;
  }

  const handleKeydown = (event: React.KeyboardEvent) => {
    if (event.key === KEYS.ESCAPE) {
      event.preventDefault();
      event.nativeEvent.stopImmediatePropagation();
      event.stopPropagation();
      props.onCloseRequest();
    }
  };

  return createPortal(
    <div
      className={clsx("Modal", props.className, {
        "animations-disabled": animationsDisabled,
      })}
      role="dialog"
      aria-modal="true"
      onKeyDown={handleKeydown}
      aria-labelledby={props.labelledBy}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: The backdrop handles pointer dismissal; the dialog handles Escape and its close button. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: The backdrop handles pointer dismissal; the dialog handles Escape and its close button. */}
      <div
        className="Modal__background"
        onClick={closeOnClickOutside ? props.onCloseRequest : undefined}
      />
      <div
        className="Modal__content"
        style={{ "--max-width": `${props.maxWidth}px` }} // biome-ignore lint/a11y/noNoninteractiveTabindex: Modal content participates in the dialog keyboard focus cycle.
        tabIndex={0}
      >
        {props.children}
      </div>
    </div>,
    modalRoot,
  );
};
