import type { EditorInterface } from "@excalidraw/common";

// Compatibility surface for hosts; Draw supplies its own synchronization UI.
const LiveCollaborationTrigger = (
  _props: {
    isCollaborating: boolean;
    onSelect: () => void;
    editorInterface?: EditorInterface;
  } & React.ButtonHTMLAttributes<HTMLButtonElement>,
) => null;

export default LiveCollaborationTrigger;
