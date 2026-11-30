import { Braces } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

import type { VariableGroup } from "~/lib/variables";

export function VariableMenu({
  groups,
  onInsert,
  onClose,
  triggerSize = "icon",
  triggerClassName,
}: {
  groups: VariableGroup[];
  onInsert: (placeholder: string) => void;
  // Called instead of Radix's default close behavior, which refocuses the
  // trigger button — use this to refocus the field that was inserted into.
  onClose?: () => void;
  triggerSize?: "icon" | "icon-sm";
  triggerClassName?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={triggerSize}
          className={triggerClassName}
          aria-label="Add variable"
        >
          <Braces />
        </Button>
      </DropdownMenuTrigger>
      {/* data-no-pan: the menus are portals, but their events bubble through
          the React tree to the canvas editor, which they must not pan or
          deselect */}
      <DropdownMenuContent
        data-no-pan
        data-info-popup
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClose?.();
        }}
      >
        <DropdownMenuLabel>Add variable</DropdownMenuLabel>
        {groups.map((group) => (
          <DropdownMenuSub key={group.group}>
            <DropdownMenuSubTrigger>{group.group}</DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent data-no-pan data-info-popup>
                {group.variables.map((v) => (
                  <DropdownMenuItem
                    key={v.placeholder}
                    onSelect={() => onInsert(v.placeholder)}
                  >
                    {v.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
