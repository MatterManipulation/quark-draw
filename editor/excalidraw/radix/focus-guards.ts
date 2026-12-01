import { useEffect } from "react";
import { useExcalidrawContainer } from "../components/App";

const owners = new WeakMap<HTMLElement, { count: number; guards: HTMLElement[] }>();

/** Keep Radix's keyboard boundaries inside the owning editor. */
export const useFocusGuards = () => {
  const { container } = useExcalidrawContainer();
  useEffect(() => {
    if (!container) return;
    let owner = owners.get(container);
    if (!owner) {
      const guards = [0, 1].map(() => {
        const guard = container.ownerDocument.createElement("span");
        guard.dataset.radixFocusGuard = "";
        guard.className = "draw-focus-guard";
        guard.tabIndex = 0;
        return guard;
      });
      container.prepend(guards[0]!);
      container.append(guards[1]!);
      owner = { count: 0, guards };
      owners.set(container, owner);
    }
    owner.count++;
    return () => {
      if (--owner.count === 0) {
        owner.guards.forEach((guard) => {
          guard.remove();
        });
        owners.delete(container);
      }
    };
  }, [container]);
};
