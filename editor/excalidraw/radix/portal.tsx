import { Portal as RadixPortal } from "@radix-ui/react-portal";
import { forwardRef } from "react";
import { useExcalidrawContainer } from "../components/App";

/** Radix's portal without its page-body default. */
export const Portal = forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof RadixPortal>
>(({ container, ...props }, ref) => {
  const { container: root } = useExcalidrawContainer();
  if (!root) return null;
  const target = container && root.contains(container) ? container : root;
  return <RadixPortal {...props} container={target} ref={ref} />;
});
