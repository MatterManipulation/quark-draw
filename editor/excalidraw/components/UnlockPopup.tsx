import { sceneCoordsToViewportCoords } from "@excalidraw/common";
import {
  getCommonBounds,
  getElementsInGroup,
  isNonDeletedElement,
  selectGroupsFromGivenElements,
} from "@excalidraw/element";
import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";
import { flushSync } from "react-dom";

import { actionToggleElementLock } from "../actions";
import { t } from "../i18n";

import "./UnlockPopup.css";

import type { AppState } from "../types";

import type App from "./App";
import { LockedIconFilled } from "./icons";

const UnlockPopup = ({
  app,
  activeLockedId,
}: {
  app: App;
  activeLockedId: NonNullable<AppState["activeLockedId"]>;
}) => {
  const candidateElement = app.scene.getElement(activeLockedId);
  // SAFETY: This should never happen, but log it just in case
  if (candidateElement && !isNonDeletedElement(candidateElement)) {
    console.error(
      "[NONDELETED][INVARIANT] UnlockPopup: activeLockedId points to a deleted element",
    );
  }
  const element: NonDeletedExcalidrawElement | null =
    candidateElement && isNonDeletedElement(candidateElement) ? candidateElement : null;

  const elements = element
    ? [element]
    : getElementsInGroup<NonDeletedExcalidrawElement>(
        app.scene.getNonDeletedElementsMap(),
        activeLockedId,
      );

  if (elements.length === 0) {
    return null;
  }

  const [x, y] = getCommonBounds(elements);
  const { x: viewX, y: viewY } = sceneCoordsToViewportCoords({ sceneX: x, sceneY: y }, app.state);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: not verified: changing this pointer control may alter keyboard, focus, or drag behavior.
    // biome-ignore lint/a11y/useKeyWithClickEvents: not verified: changing this pointer control may alter keyboard, focus, or drag behavior.
    <div
      className="UnlockPopup"
      style={{
        bottom: `${app.state.height + 12 - viewY + app.state.offsetTop}px`,
        left: `${viewX - app.state.offsetLeft}px`,
      }}
      onClick={() => {
        flushSync(() => {
          const groupIds = selectGroupsFromGivenElements(elements, app.state);
          app.setState({
            selectedElementIds: Object.fromEntries(
              elements.map((element) => [element.id, true as const]),
            ),
            selectedGroupIds: groupIds,
            activeLockedId: null,
          });
        });
        app.actionManager.executeAction(actionToggleElementLock);
      }}
      title={t("labels.elementLock.unlock")}
    >
      {LockedIconFilled}
    </div>
  );
};

export default UnlockPopup;
