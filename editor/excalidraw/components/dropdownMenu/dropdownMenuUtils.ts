import React from "react";

const getMenuComponent = (component: string) => (children: React.ReactNode) => {
  const comp = React.Children.toArray(children).find(
    (child) =>
      React.isValidElement(child) &&
      typeof child.type !== "string" &&
      // @ts-expect-error React component constructors can carry displayName at runtime.
      child?.type.displayName &&
      // @ts-expect-error React component constructors can carry displayName at runtime.
      child.type.displayName === component,
  );
  if (!comp) {
    return null;
  }
  return comp;
};

export const getMenuTriggerComponent = getMenuComponent("DropdownMenuTrigger");
export const getMenuContentComponent = getMenuComponent("DropdownMenuContent");
export const getSubMenuTriggerComponent = getMenuComponent("DropdownMenuSubTrigger");
export const getSubMenuContentComponent = getMenuComponent("DropdownMenuSubContent");
