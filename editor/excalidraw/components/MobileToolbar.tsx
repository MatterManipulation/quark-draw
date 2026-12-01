import { capitalizeString, KEYS } from "@excalidraw/common";
import { useFinger } from "@matter/ui";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { t } from "../i18n";
import { useExcalidrawContainer } from "./App";

import DropdownMenu from "./dropdownMenu/DropdownMenu";
import {
  ArrowIcon,
  bucketFillIcon,
  DotsIcon,
  drawShapeToolIcon,
  frameToolIcon,
  handIcon,
  ImageIcon,
  LineIcon,
  laserPointerToolIcon,
  stickyNoteToolIcon,
  TextIcon,
} from "./icons";
import { ToolPopover } from "./ToolPopover";
import {
  EraserToolButton,
  FrameToolButton,
  FreedrawToolPopover,
  getToolShortcut,
  HandToolButton,
  ImageToolButton,
  isToolButtonDisabled,
  SelectionToolPopover,
  TextToolButton,
  TOOLS,
} from "./Tools";

import "./ToolIcon.css";
import "./MobileToolbar.css";

import type { AppClassProperties, UIAppState } from "../types";

type MobileToolbarProps = {
  app: AppClassProperties;
  setAppState: React.Component<any, UIAppState>["setState"];
};

export const MobileToolbar = ({ app, setAppState }: MobileToolbarProps) => {
  const activeTool = app.state.activeTool;
  const [isOtherShapesMenuOpen, setIsOtherShapesMenuOpen] = useState(false);
  // More tools' list opens above the bar and keeps clear of the board's top
  // row (Menu, Library): on a phone lying down there is little room, and the
  // list scrolls in what there is (`.App-toolbar__extra-tools-dropdown`).
  const { container } = useExcalidrawContainer();
  const [clearOfTop, setClearOfTop] = useState(8);
  const topRowEnd = () => {
    if (!container) return 8;
    const top = container.getBoundingClientRect().top;
    const ends = [...container.querySelectorAll(".main-menu-trigger, .sidebar-trigger")].map(
      (each) => each.getBoundingClientRect().bottom - top,
    );
    return Math.max(0, ...ends) + 8;
  };
  const [lastActiveGenericShape, setLastActiveGenericShape] = useState<
    "rectangle" | "diamond" | "ellipse"
  >("rectangle");
  const [lastActiveLinearElement, setLastActiveLinearElement] = useState<"arrow" | "line">("arrow");

  // keep lastActiveGenericShape in sync with active tool if user switches via other UI
  useEffect(() => {
    if (
      activeTool.type === "rectangle" ||
      activeTool.type === "diamond" ||
      activeTool.type === "ellipse"
    ) {
      setLastActiveGenericShape(activeTool.type);
    }
  }, [activeTool.type]);

  // keep lastActiveLinearElement in sync with active tool if user switches via other UI
  useEffect(() => {
    if (activeTool.type === "arrow" || activeTool.type === "line") {
      setLastActiveLinearElement(activeTool.type);
    }
  }, [activeTool.type]);

  const frameToolSelected = activeTool.type === "frame";
  const drawShapeToolSelected = activeTool.type === "autoshape";
  const laserToolSelected = activeTool.type === "laser";
  const bucketFillToolSelected = activeTool.type === "bucketfill";
  const stickyNoteToolSelected = activeTool.type === "stickynote";

  const SHAPE_TOOLS = (["rectangle", "diamond", "ellipse"] as const).map((type) => ({
    type,
    icon: TOOLS[type].icon,
    title: capitalizeString(t(`toolBar.${type}`)),
    fillable: TOOLS[type].fillable,
  }));

  const LINEAR_ELEMENT_TOOLS = (["arrow", "line"] as const).map((type) => ({
    type,
    icon: TOOLS[type].icon,
    title: capitalizeString(t(`toolBar.${type}`)),
    fillable: TOOLS[type].fillable,
  }));

  const [toolbarWidth, setToolbarWidth] = useState(0);

  // Under a finger each tool is a 40 px target, the toolbar's end (the
  // host's, Add from a quark) counts among the seven that show where they
  // fit, and Arrow, then Text, are the first to go into More tools: a finger
  // draws and rubs out far more than it types a label. Where even seven
  // don't fit (a 320 px phone's strip has 284), Hand goes too: two fingers
  // move the board. With a mouse, as it always was.
  const coarse = useFinger();
  const WIDTH = coarse ? 40 : 36;
  const GAP = 4;

  // hand, selection, freedraw, eraser, rectangle, arrow, others; under a
  // finger the toolbar's end in place of arrow
  const MIN_TOOLS = 7;
  const MIN_WIDTH = MIN_TOOLS * WIDTH + (MIN_TOOLS - 1) * GAP;
  const ADDITIONAL_WIDTH = WIDTH + GAP;
  const arrowFirst = coarse ? 1 : 0;

  const showHandToolOutside = !coarse || toolbarWidth >= MIN_WIDTH;
  const showArrowToolOutside = !coarse || toolbarWidth >= MIN_WIDTH + 1 * ADDITIONAL_WIDTH;
  const showTextToolOutside = toolbarWidth >= MIN_WIDTH + (1 + arrowFirst) * ADDITIONAL_WIDTH;
  const showImageToolOutside = toolbarWidth >= MIN_WIDTH + (2 + arrowFirst) * ADDITIONAL_WIDTH;
  // As the wide toolbar: no picture tool where the host turned it off.
  const imageTool = app.props.UIOptions.tools?.image !== false;
  const showFrameToolOutside = toolbarWidth >= MIN_WIDTH + (3 + arrowFirst) * ADDITIONAL_WIDTH;

  const extraTools: readonly (typeof activeTool.type)[] = (
    ["hand", "arrow", "line", "text", "stickynote", "frame", "laser", "bucketfill"] as const
  ).filter((tool) => {
    if (showHandToolOutside && tool === "hand") {
      return false;
    }
    if (showArrowToolOutside && (tool === "arrow" || tool === "line")) {
      return false;
    }
    if (showTextToolOutside && tool === "text") {
      return false;
    }
    if (showFrameToolOutside && tool === "frame") {
      return false;
    }
    return true;
  });
  const extraToolSelected = extraTools.includes(activeTool.type);
  const extraIcon = extraToolSelected
    ? activeTool.type === "hand"
      ? handIcon
      : activeTool.type === "arrow" || activeTool.type === "line"
        ? activeTool.type === "arrow"
          ? ArrowIcon
          : LineIcon
        : activeTool.type === "text"
          ? TextIcon
          : activeTool.type === "image"
            ? ImageIcon
            : activeTool.type === "frame"
              ? frameToolIcon
              : activeTool.type === "stickynote"
                ? stickyNoteToolIcon
                : activeTool.type === "laser"
                  ? laserPointerToolIcon
                  : activeTool.type === "bucketfill"
                    ? bucketFillIcon
                    : DotsIcon
    : DotsIcon;

  const toolProps = { app, activeTool };

  return (
    <div
      className="mobile-toolbar"
      ref={(div) => {
        if (div) {
          setToolbarWidth(div.getBoundingClientRect().width);
        }
      }}
    >
      {/* Hand Tool */}
      {showHandToolOutside && <HandToolButton {...toolProps} />}

      {/* Selection Tool */}
      <SelectionToolPopover {...toolProps} setAppState={setAppState} />

      {/* Free Draw */}
      <FreedrawToolPopover {...toolProps} />

      {/* Eraser */}
      <EraserToolButton {...toolProps} />

      {/* Rectangle/Diamond/Ellipse */}
      <ToolPopover
        app={app}
        options={SHAPE_TOOLS}
        activeTool={activeTool}
        defaultOption={lastActiveGenericShape}
        data-testid="toolbar-rectangle"
        onToolChange={(type: string) => {
          if (type === "rectangle" || type === "diamond" || type === "ellipse") {
            setLastActiveGenericShape(type);
            app.setActiveTool({ type });
          }
        }}
        displayedOption={
          SHAPE_TOOLS.find((tool) => tool.type === lastActiveGenericShape)! || SHAPE_TOOLS[0]!
        }
      />

      {/* Arrow/Line */}
      {showArrowToolOutside && (
        <ToolPopover
          app={app}
          options={LINEAR_ELEMENT_TOOLS}
          activeTool={activeTool}
          defaultOption={lastActiveLinearElement}
          data-testid="toolbar-arrow"
          onToolChange={(type: string) => {
            if (type === "arrow" || type === "line") {
              setLastActiveLinearElement(type);
              app.setActiveTool({ type });
            }
          }}
          displayedOption={
            LINEAR_ELEMENT_TOOLS.find((tool) => tool.type === lastActiveLinearElement)! ||
            LINEAR_ELEMENT_TOOLS[0]!
          }
        />
      )}

      {/* Text Tool */}
      {showTextToolOutside && <TextToolButton {...toolProps} />}

      {/* Image */}
      {imageTool && showImageToolOutside && <ImageToolButton {...toolProps} />}

      {/* Frame Tool */}
      {showFrameToolOutside && <FrameToolButton {...toolProps} />}

      {/* Other Shapes */}
      <DropdownMenu open={isOtherShapesMenuOpen}>
        <DropdownMenu.Trigger
          className={clsx(
            "App-toolbar__extra-tools-trigger App-toolbar__extra-tools-trigger--mobile",
            {
              "App-toolbar__extra-tools-trigger--selected":
                extraToolSelected || isOtherShapesMenuOpen,
            },
          )}
          onToggle={() => {
            if (!isOtherShapesMenuOpen) setClearOfTop(topRowEnd());
            setIsOtherShapesMenuOpen(!isOtherShapesMenuOpen);
            setAppState({ openMenu: null, openPopup: null });
          }}
          title={t("toolBar.extraTools")}
          style={{
            width: WIDTH,
            height: WIDTH,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {extraIcon}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          onClickOutside={() => setIsOtherShapesMenuOpen(false)}
          onSelect={() => setIsOtherShapesMenuOpen(false)}
          className="App-toolbar__extra-tools-dropdown"
          align="start"
          side="top"
          collisionPadding={{ top: clearOfTop, right: 8, bottom: 8, left: 8 }}
        >
          {!showHandToolOutside && (
            <DropdownMenu.Item
              onSelect={() => app.setActiveTool({ type: "hand" })}
              icon={handIcon}
              shortcut={getToolShortcut("hand")}
              data-testid="toolbar-hand"
              selected={activeTool.type === "hand"}
              disabled={isToolButtonDisabled(app, "hand")}
            >
              {capitalizeString(t("toolBar.hand"))}
            </DropdownMenu.Item>
          )}
          {!showArrowToolOutside &&
            LINEAR_ELEMENT_TOOLS.map((tool) => (
              <DropdownMenu.Item
                key={tool.type}
                onSelect={() => {
                  setLastActiveLinearElement(tool.type);
                  app.setActiveTool({ type: tool.type });
                }}
                icon={tool.type === "arrow" ? ArrowIcon : LineIcon}
                shortcut={getToolShortcut(tool.type)}
                data-testid={`toolbar-${tool.type}`}
                selected={activeTool.type === tool.type}
                disabled={isToolButtonDisabled(app, tool.type)}
              >
                {tool.title}
              </DropdownMenu.Item>
            ))}
          {!showTextToolOutside && (
            <DropdownMenu.Item
              onSelect={() => app.setActiveTool({ type: "text" })}
              icon={TextIcon}
              shortcut={KEYS.T.toLocaleUpperCase()}
              data-testid="toolbar-text"
              selected={activeTool.type === "text"}
              disabled={isToolButtonDisabled(app, "text")}
            >
              {t("toolBar.text")}
            </DropdownMenu.Item>
          )}

          {imageTool && !showImageToolOutside && (
            <DropdownMenu.Item
              onSelect={() => app.setActiveTool({ type: "image" })}
              icon={ImageIcon}
              data-testid="toolbar-image"
              selected={activeTool.type === "image"}
              disabled={isToolButtonDisabled(app, "image")}
            >
              {t("toolBar.image")}
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            onSelect={() => app.setActiveTool({ type: "stickynote" })}
            icon={stickyNoteToolIcon}
            shortcut={KEYS.N.toLocaleUpperCase()}
            data-testid="toolbar-stickynote"
            selected={stickyNoteToolSelected}
            disabled={isToolButtonDisabled(app, "stickynote")}
          >
            {t("toolBar.stickynote")}
          </DropdownMenu.Item>

          {!showFrameToolOutside && (
            <DropdownMenu.Item
              onSelect={() => app.setActiveTool({ type: "frame" })}
              icon={frameToolIcon}
              shortcut={KEYS.F.toLocaleUpperCase()}
              data-testid="toolbar-frame"
              selected={frameToolSelected}
              disabled={isToolButtonDisabled(app, "frame")}
            >
              {t("toolBar.frame")}
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item
            onSelect={() => app.setActiveTool({ type: "autoshape" })}
            icon={drawShapeToolIcon}
            shortcut={getToolShortcut("autoshape")}
            data-testid="toolbar-autoshape"
            selected={drawShapeToolSelected}
            disabled={isToolButtonDisabled(app, "autoshape")}
          >
            {t("toolBar.autoshape")}
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => app.setActiveTool({ type: "laser" })}
            icon={laserPointerToolIcon}
            data-testid="toolbar-laser"
            selected={laserToolSelected}
            shortcut={KEYS.K.toLocaleUpperCase()}
            disabled={isToolButtonDisabled(app, "laser")}
          >
            {t("toolBar.laser")}
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => app.setActiveTool({ type: "bucketfill" })}
            icon={bucketFillIcon}
            data-testid="toolbar-bucketfill"
            selected={bucketFillToolSelected}
            shortcut={KEYS.B.toLocaleUpperCase()}
            disabled={isToolButtonDisabled(app, "bucketfill")}
          >
            {t("toolBar.bucketfill")}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu>
      {app.props.renderToolbarEnd?.()}
    </div>
  );
};
