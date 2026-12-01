import { checkIcon, emptyIcon } from "../icons";
import type { DropdownMenuItemProps } from "./DropdownMenuItem";
import DropdownMenuItem from "./DropdownMenuItem";

const DropdownMenuItemCheckbox = (
  props: Omit<DropdownMenuItemProps, "icon"> & { checked: boolean },
) => {
  return <DropdownMenuItem {...props} icon={props.checked ? checkIcon : emptyIcon} />;
};

export default DropdownMenuItemCheckbox;
