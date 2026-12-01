import { getTargetWindow } from "@excalidraw/common";
import clsx from "clsx";
import React from "react";

import "./Tooltip.css";

export const TOOLTIP_CLASS = "excalidraw-tooltip";
export const TOOLTIP_VISIBLE_CLASS = "excalidraw-tooltip--visible";

let tooltipId = 0;

export const getTooltipDiv = (root: HTMLElement) => {
  const ownerDocument = root.ownerDocument;
  const existingDiv = root.querySelector<HTMLDivElement>(`:scope > .${TOOLTIP_CLASS}`);
  if (existingDiv) {
    return existingDiv;
  }
  const div = ownerDocument.createElement("div");
  root.appendChild(div);
  div.setAttribute("role", "tooltip");
  div.id = `draw-tooltip-${++tooltipId}`;
  div.hidden = true;
  div.classList.add(TOOLTIP_CLASS);
  return div;
};

export const hideRootTooltip = (root: HTMLElement) => {
  const tooltip = root.querySelector<HTMLDivElement>(`:scope > .${TOOLTIP_CLASS}`);
  if (tooltip) {
    tooltip.classList.remove(TOOLTIP_VISIBLE_CLASS);
    tooltip.hidden = true;
  }
};

export const updateTooltipPosition = (
  tooltip: HTMLDivElement,
  item: {
    left: number;
    top: number;
    width: number;
    height: number;
  },
  position: "bottom" | "top" = "bottom",
) => {
  const root = tooltip.parentElement;
  if (!root) return;
  const bounds = root.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();
  const scaleX = root.offsetWidth > 0 ? bounds.width / root.offsetWidth : 1;
  const scaleY = root.offsetHeight > 0 ? bounds.height / root.offsetHeight : 1;
  const margin = 5;
  const left = Math.max(
    bounds.left + margin,
    Math.min(
      bounds.right - tooltipRect.width - margin,
      item.left + item.width / 2 - tooltipRect.width / 2,
    ),
  );
  let top =
    position === "bottom"
      ? item.top + item.height + margin
      : item.top - tooltipRect.height - margin;
  if (top + tooltipRect.height > bounds.bottom) top = item.top - tooltipRect.height - margin;
  if (top < bounds.top) top = item.top + item.height + margin;
  top = Math.max(bounds.top + margin, Math.min(top, bounds.bottom - tooltipRect.height - margin));
  Object.assign(tooltip.style, {
    top: `${(top - bounds.top) / scaleY}px`,
    left: `${(left - bounds.left) / scaleX}px`,
  });
};

/** ms before a `delay`ed tooltip shows */
export const TOOLTIP_DELAY = 500;
/**
 * ms after a tooltip hides during which a `delay`ed tooltip shows right away
 * (e.g. when moving across adjacent buttons)
 */
const TOOLTIP_WARM_WINDOW = 300;

/** a pending delayed tooltip, timed in its item's window */
let showTooltipTimer: { id: number; ownerWindow: Window; root: HTMLElement } | null = null;
let tooltipHiddenAt = 0;
/**
 * the tooltip `showTooltip` showed last (it lives in its item's document,
 * which may be another window's)
 */
let shownTooltip: HTMLDivElement | null = null;
let shownItem: HTMLElement | null = null;

const clearDescription = () => {
  if (!shownItem || !shownTooltip) return;
  const ids = (shownItem.getAttribute("aria-describedby") ?? "")
    .split(/\s+/)
    .filter((id) => id && id !== shownTooltip!.id);
  if (ids.length) shownItem.setAttribute("aria-describedby", ids.join(" "));
  else shownItem.removeAttribute("aria-describedby");
  shownItem = null;
};
/**
 * while a tooltip is visible, hides it once its item is removed from the DOM
 * (e.g. unmounted while hovered, which doesn't fire pointerleave)
 */
let tooltipItemObserver: MutationObserver | null = null;

const clearShowTooltipTimer = () => {
  if (showTooltipTimer) {
    showTooltipTimer.ownerWindow.clearTimeout(showTooltipTimer.id);
    showTooltipTimer = null;
  }
};

/** Dismisses only the tooltip or pending timer belonging to this editor. */
export const hideTooltip = (owner: HTMLElement | null) => {
  const root = owner?.closest<HTMLElement>(".excalidraw-container");
  if (!root) return;
  if (showTooltipTimer?.root === root) clearShowTooltipTimer();
  if (shownTooltip?.parentElement !== root) return;
  tooltipItemObserver?.disconnect();
  tooltipItemObserver = null;
  const tooltip = shownTooltip;
  clearDescription();
  shownTooltip = null;
  if (tooltip?.classList.contains(TOOLTIP_VISIBLE_CLASS)) {
    tooltip.classList.remove(TOOLTIP_VISIBLE_CLASS);
    tooltip.hidden = true;
    tooltipHiddenAt = Date.now();
  }
};

const updateTooltip = (
  item: HTMLElement,
  tooltip: HTMLDivElement,
  label: string,
  long: boolean,
  position: "bottom" | "top",
) => {
  clearDescription();
  if (shownTooltip && shownTooltip !== tooltip) {
    // shown in another document before
    shownTooltip.classList.remove(TOOLTIP_VISIBLE_CLASS);
    shownTooltip.hidden = true;
  }
  shownTooltip = tooltip;
  shownItem = item;
  item.setAttribute(
    "aria-describedby",
    [item.getAttribute("aria-describedby"), tooltip.id].filter(Boolean).join(" "),
  );
  tooltip.hidden = false;
  tooltip.classList.add(TOOLTIP_VISIBLE_CLASS);
  tooltip.style.minWidth = "0";
  tooltip.style.maxWidth = long ? "min(50ch, calc(100% - 10px))" : "min(32rem, calc(100% - 10px))";

  tooltip.textContent = label;

  const itemRect = item.getBoundingClientRect();
  updateTooltipPosition(tooltip, itemRect, position);

  tooltipItemObserver?.disconnect();
  tooltipItemObserver = new MutationObserver(() => {
    if (!item.isConnected) {
      hideTooltip(tooltip);
    }
  });
  tooltipItemObserver.observe(item.ownerDocument.body, {
    childList: true,
    subtree: true,
  });
};

/**
 * Shows the tooltip for `item`. For elements that can't be wrapped
 * in <Tooltip>. Pair with `hideTooltip(item)`.
 */
export const showTooltip = (
  item: HTMLElement,
  label: string,
  {
    long = false,
    delay = false,
    position = "bottom",
  }: {
    long?: boolean;
    /** show after a short delay (unless a tooltip was visible just now) */
    delay?: boolean;
    position?: "bottom" | "top";
  } = {},
) => {
  const root = item.closest<HTMLElement>(".excalidraw-container");
  if (!root) return;
  const show = () => {
    // item may have been unmounted while the delayed tooltip was pending
    showTooltipTimer = null;
    if (item.isConnected) {
      updateTooltip(item, getTooltipDiv(root), label, long, position);
    }
  };
  clearShowTooltipTimer();
  const ownerWindow = getTargetWindow(item);
  if (ownerWindow && delay && Date.now() - tooltipHiddenAt > TOOLTIP_WARM_WINDOW) {
    showTooltipTimer = {
      id: ownerWindow.setTimeout(show, TOOLTIP_DELAY),
      ownerWindow,
      root,
    };
  } else {
    show();
  }
};

type TooltipProps = {
  children: React.ReactNode;
  label: string;
  long?: boolean;
  style?: React.CSSProperties;
  className?: string;
  disabled?: boolean;
  /** show after a short delay (unless a tooltip was visible just now) */
  delay?: boolean;
};

export const Tooltip = ({
  children,
  label,
  long = false,
  style,
  className,
  disabled,
  delay = false,
}: TooltipProps) => {
  if (disabled) {
    return null;
  }
  return (
    <div
      className={clsx("excalidraw-tooltip-wrapper", className)}
      onPointerEnter={(event) => showTooltip(event.currentTarget, label, { long, delay })}
      onPointerLeave={(event) => hideTooltip(event.currentTarget)}
      data-tooltip={label}
      style={style}
    >
      {children}
    </div>
  );
};
