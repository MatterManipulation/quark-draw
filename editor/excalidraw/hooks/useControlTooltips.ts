import { useEffect } from "react";
import { useExcalidrawContainer } from "../components/App";
import { hideTooltip, showTooltip } from "../components/Tooltip";

const CONTROL =
  'button, input, textarea, select, a[href], [role="button"], [role="menuitem"], [role="tab"], [role="radio"]';

/** Titles and accessible labels are the source for every control's tooltip. */
export const useControlTooltips = () => {
  const { container } = useExcalidrawContainer();

  useEffect(() => {
    if (!container) return;
    let current: HTMLElement | null = null;
    const controlAt = (target: EventTarget | null) => {
      if (!(target instanceof container.ownerDocument.defaultView!.Element)) return null;
      const candidate = target.closest<HTMLElement>(`${CONTROL}, label`);
      const control =
        candidate instanceof container.ownerDocument.defaultView!.HTMLLabelElement
          ? candidate.control
          : candidate;
      return control?.closest(".excalidraw-container") === container ? control : null;
    };
    const nameOf = (control: HTMLElement) => {
      const labelledBy = control.getAttribute("aria-labelledby");
      return (
        control.closest<HTMLElement>("[data-tooltip]")?.dataset.tooltip ||
        control.getAttribute("title") ||
        control.getAttribute("aria-label") ||
        labelledBy
          ?.split(/\s+/)
          .map((id) => container.ownerDocument.getElementById(id)?.textContent)
          .join(" ") ||
        ("labels" in control
          ? Array.from((control as HTMLInputElement).labels ?? [])
              .map((label) => label.textContent)
              .join(" ")
          : "") ||
        control.textContent?.trim()
      );
    };
    /** Whether the keyboard put the focus on `control` (true where the
     * engine can't say, as in a test's DOM). */
    const byKeyboard = (control: HTMLElement) => {
      try {
        return control.matches(":focus-visible");
      } catch {
        return true;
      }
    };
    /** The control under a press, and its name: neither the focus that press
     * gives it nor the pointer still resting on it (on the same control, or
     * on the one drawn in its place once it toggled) brings its tooltip back. */
    let pressed: HTMLElement | null = null;
    let pressedName: string | undefined;
    const show = (event: Event) => {
      const control = controlAt(event.target);
      if (!control || (control === current && event.type === "pointerover")) return;
      const label = nameOf(control);
      if (
        // Focus names a control only when the keyboard put it there: a panel
        // that focuses its first control as it opens named it, at the board's
        // corner, before the panel had a place.
        (event.type === "focusin" && (control === pressed || !byKeyboard(control))) ||
        (event.type === "pointerover" && label !== undefined && label === pressedName)
      ) {
        current = control;
        return;
      }
      pressedName = undefined;
      if (!label) return;
      current = control;
      showTooltip(control, label, { delay: event.type === "pointerover" });
    };
    const leave = (event: Event) => {
      const next = controlAt((event as FocusEvent | PointerEvent).relatedTarget);
      if (next === current) return;
      // Off every control: the next time over the pressed one names it again.
      if (!next && event.type === "pointerout") pressedName = undefined;
      current = null;
      hideTooltip(container);
    };
    // A tooltip goes on a press and on any key: it would lie over the menu
    // or the panel its control opens.
    const press = (event: Event) => {
      pressed = controlAt(event.target);
      pressedName = pressed ? nameOf(pressed) : undefined;
      hideTooltip(container);
    };
    const released = () => {
      pressed = null;
    };
    const dismiss = () => hideTooltip(container);
    container.addEventListener("pointerover", show, true);
    container.addEventListener("pointerout", leave, true);
    container.addEventListener("focusin", show, true);
    container.addEventListener("focusout", leave, true);
    container.addEventListener("keydown", dismiss, true);
    container.addEventListener("pointerdown", press, true);
    container.addEventListener("pointerup", released, true);
    return () => {
      container.removeEventListener("pointerdown", press, true);
      container.removeEventListener("pointerup", released, true);
      container.removeEventListener("pointerover", show, true);
      container.removeEventListener("pointerout", leave, true);
      container.removeEventListener("focusin", show, true);
      container.removeEventListener("focusout", leave, true);
      container.removeEventListener("keydown", dismiss, true);
      if (current) hideTooltip(container);
    };
  }, [container]);
};
