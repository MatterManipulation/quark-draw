import clsx from "clsx";
import React from "react";

import "./FixedSideContainer.css";

type FixedSideContainerProps = {
  children: React.ReactNode;
  side: "top" | "left" | "right";
  className?: string;
};

export const FixedSideContainer = ({ children, side, className }: FixedSideContainerProps) => (
  <div className={clsx("FixedSideContainer", `FixedSideContainer_side_${side}`, className)}>
    {children}
  </div>
);
