import { Fragment } from "react";
import { Braces } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";

import {
  DATE_FORMATS,
  formatDate,
  type DateFormat,
  type VariableDef,
  type VariableGroup,
} from "~/lib/variables";

// Fixed sample date for the format previews (day and month are distinguishable)
const PREVIEW_DATE = new Date(Date.UTC(2026, 2, 9));

export function VariableMenu({
  groups,
  onInsert,
  onClose,
  triggerSize = "icon",
  locale = "en-US",
}: {
  groups: VariableGroup[];
  // Locale for the date format previews
  locale?: string;
  onInsert: (placeholder: string) => void;
  // Called instead of Radix's default close behavior, which refocuses the
  // trigger button — use this to refocus the field that was inserted into.
  onClose?: () => void;
  triggerSize?: "icon" | "icon-sm";
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size={triggerSize}>
          <Braces />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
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
              <DropdownMenuSubContent>
                {group.variables
                  .filter((v) => !v.legacy)
                  .map((v) => (
                    <Fragment key={v.placeholder}>
                      {v.separatorBefore && <DropdownMenuSeparator />}
                      {v.defaultFormat ? (
                        <DateVariableItem
                          variable={v}
                          defaultFormat={v.defaultFormat}
                          locale={locale}
                          onInsert={onInsert}
                        />
                      ) : (
                        <DropdownMenuItem
                          onSelect={() => onInsert(v.placeholder)}
                        >
                          {v.label}
                        </DropdownMenuItem>
                      )}
                    </Fragment>
                  ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// A date variable opens a submenu to choose how the date is displayed. The
// first entry inserts the plain placeholder, which uses the default format.
function DateVariableItem({
  variable,
  defaultFormat,
  locale,
  onInsert,
}: {
  variable: VariableDef;
  defaultFormat: DateFormat;
  locale: string;
  onInsert: (placeholder: string) => void;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>{variable.label}</DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent>
          <DropdownMenuItem onSelect={() => onInsert(variable.placeholder)}>
            Default
            <FormatPreview locale={locale} format={defaultFormat} />
          </DropdownMenuItem>
          {(Object.keys(DATE_FORMATS) as DateFormat[]).map((format) => (
            <DropdownMenuItem
              key={format}
              onSelect={() => onInsert(`${variable.placeholder}:${format}`)}
            >
              {DATE_FORMATS[format].label}
              <FormatPreview locale={locale} format={format} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

// Example of a date format, styled like a menu shortcut (right-aligned, muted)
function FormatPreview({
  locale,
  format,
}: {
  locale: string;
  format: DateFormat;
}) {
  return (
    <DropdownMenuShortcut className="pl-4 tracking-normal">
      {formatDate(PREVIEW_DATE, locale, format)}
    </DropdownMenuShortcut>
  );
}
