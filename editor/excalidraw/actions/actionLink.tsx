import { KEYS } from "@excalidraw/common";
import {
  CaptureUpdateAction,
  getNonDeletedElements,
  isEmbeddableElement,
  isLiveEmbed,
} from "@excalidraw/element";
import { getContextMenuLabel } from "../components/hyperlink/Hyperlink";
import { IconButton } from "../components/IconButton";
import { LinkIcon } from "../components/icons";
import { t } from "../i18n";
import { getSelectedElements } from "../scene";
import { getShortcutKey } from "../shortcut";

import { register } from "./register";

export const actionLink = register({
  name: "hyperlink",
  label: (elements, appState) => getContextMenuLabel(getNonDeletedElements(elements), appState),
  icon: LinkIcon,
  perform: (elements, appState) => {
    if (appState.showHyperlinkPopup === "editor") {
      return false;
    }

    return {
      elements,
      appState: {
        ...appState,
        showHyperlinkPopup: "editor",
        openMenu: null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    };
  },
  trackEvent: { category: "hyperlink", action: "click" },
  keyTest: (event) => event[KEYS.CTRL_OR_CMD] && event.key === KEYS.K,
  predicate: (elements, appState) => {
    const selectedElements = getSelectedElements(elements, appState);
    // A live item holds a reference, never a link.
    return selectedElements.length === 1 && !isLiveEmbed(selectedElements[0]);
  },
  PanelComponent: ({ elements, appState, updateData }) => {
    const selectedElements = getSelectedElements(elements, appState);

    return (
      <IconButton
        type="toggle"
        icon={LinkIcon}
        aria-label={t(getContextMenuLabel(getNonDeletedElements(elements), appState))}
        title={`${t(getContextMenuLabel(getNonDeletedElements(elements), appState))} — ${getShortcutKey("CtrlOrCmd+K")}`}
        onSelect={() => updateData(null)}
        checked={selectedElements.length === 1 && !!selectedElements[0]!.link}
      />
    );
  },
});
