// Page control of the canvas editor: a small collapsible panel above the
// layers, with the page size and the background PDF of the template (upload,
// download, show/hide and remove), like the background section of the classic
// editor.
import { useRef, useState } from "react";
import {
  Download,
  Eye,
  EyeOff,
  FileText,
  Image,
  LoaderCircle,
  PanelLeftClose,
  Trash2,
  Upload,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { InputTiny } from "~/components/ui/input-tiny";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

import { detectPageSize, formatBytes, pageSizes } from "~/lib/page-sizes";

export type CanvasPageProps = {
  pageWidth: number;
  pageHeight: number;
  // Byte size of the uploaded background PDF; null for a blank page
  backgroundBytes: number | null;
  // The background is drawn on the canvas (not saved, just for the editor)
  showBackground: boolean;
  onShowBackgroundChange: (show: boolean) => void;
  // The controls are disabled (archived template, or a change is running)
  busy: boolean;
  // An upload is in progress, through the button or by dropping a file
  uploading: boolean;
  downloadHref: string;
  onUpload: (file: File) => void;
  onRemoveBackground: () => void;
  onSizeChange: (width: number, height: number) => void;
};

export function CanvasPage({
  pageWidth,
  pageHeight,
  backgroundBytes,
  showBackground,
  onShowBackgroundChange,
  busy,
  uploading,
  downloadHref,
  onUpload,
  onRemoveBackground,
  onSizeChange,
}: CanvasPageProps) {
  const [open, setOpen] = useState(true);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const hasPdf = backgroundBytes !== null;
  const standardSize = detectPageSize(pageWidth, pageHeight);
  const [customSize, setCustomSize] = useState(standardSize === null);
  const selectValue =
    customSize || standardSize === null
      ? "custom"
      : `${standardSize.id}-${standardSize.orientation}`;

  const submitSize = (width: number, height: number) => {
    if (width === pageWidth && height === pageHeight) return;
    onSizeChange(width, height);
  };

  if (!open) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            className="bg-background shadow-xs"
            aria-label="Show page"
            aria-expanded={false}
            onClick={() => setOpen(true)}
          >
            <FileText />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right">Show page</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <div className="w-[232px] cursor-default rounded-lg border bg-background p-1 shadow-md">
      <div className="flex items-center justify-between pl-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <FileText className="size-3.5" />
          Page
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Hide page"
          aria-expanded
          onClick={() => setOpen(false)}
        >
          <PanelLeftClose />
        </Button>
      </div>

      <div className="mt-1 flex flex-col gap-1">
        {hasPdf ? (
          <p className="px-2 py-1 font-mono text-xs text-muted-foreground">
            {standardSize &&
              `${standardSize.label} ${standardSize.orientation}, `}
            {pageWidth} × {pageHeight} pt, {formatBytes(backgroundBytes)}
          </p>
        ) : (
          <div className="flex flex-col gap-1 px-1 pb-1">
            <Select
              value={selectValue}
              disabled={busy}
              onValueChange={(value) => {
                if (value === "custom") {
                  setCustomSize(true);
                  return;
                }
                setCustomSize(false);
                const size = pageSizes.find((s) => value.startsWith(s.id))!;
                if (value.endsWith("landscape")) {
                  submitSize(size.height, size.width);
                } else {
                  submitSize(size.width, size.height);
                }
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label="Page size"
                className="h-8 w-full text-xs"
              >
                <SelectValue placeholder="Page size" />
              </SelectTrigger>
              <SelectContent>
                {pageSizes.map((size) => (
                  <PageSizeItems
                    key={size.id}
                    id={size.id}
                    label={size.label}
                  />
                ))}
                <SelectItem value="custom">Custom</SelectItem>
              </SelectContent>
            </Select>
            {selectValue === "custom" && (
              <CustomSize
                // remount when the stored size changes
                key={`${pageWidth}x${pageHeight}`}
                width={pageWidth}
                height={pageHeight}
                onSubmit={submitSize}
              />
            )}
          </div>
        )}

        <div className="flex items-center gap-1 py-0.5 pl-2 pr-1 text-xs">
          <Image className="size-4 shrink-0" />
          <span
            className={`grow ${showBackground ? "" : "text-muted-foreground"}`}
          >
            Background
          </span>
          {uploading && (
            <LoaderCircle
              className="size-3.5 shrink-0 animate-spin text-muted-foreground"
              role="status"
              aria-label="Uploading background"
            />
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label={
                  showBackground ? "Hide background" : "Show background"
                }
                onClick={() => onShowBackgroundChange(!showBackground)}
              >
                {showBackground ? (
                  <Eye className="size-3.5" />
                ) : (
                  <EyeOff className="size-3.5" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {showBackground ? "Hide background" : "Show background"}
            </TooltipContent>
          </Tooltip>
          {hasPdf && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6" asChild>
                  <a
                    href={downloadHref}
                    download
                    aria-label="Download background"
                  >
                    <Download className="size-3.5" />
                  </a>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Download background</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6"
                disabled={busy}
                aria-label={hasPdf ? "Replace background" : "Upload background"}
                onClick={() => fileInput.current?.click()}
              >
                <Upload className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {hasPdf ? "Replace background" : "Upload background"}
            </TooltipContent>
          </Tooltip>
          {hasPdf && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  disabled={busy}
                  aria-label="Remove background PDF"
                  onClick={() => setConfirmingRemove(true)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Remove background PDF
              </TooltipContent>
            </Tooltip>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUpload(file);
              // The same file can be chosen again
              event.target.value = "";
            }}
          />
        </div>
      </div>

      <Dialog open={confirmingRemove} onOpenChange={setConfirmingRemove}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Remove background PDF?</DialogTitle>
            <DialogDescription>
              The template will fall back to a blank A4 portrait page. This
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmingRemove(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                onRemoveBackground();
                setConfirmingRemove(false);
              }}
            >
              Remove background
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PageSizeItems({ id, label }: { id: string; label: string }) {
  return (
    <>
      <SelectItem value={`${id}-portrait`}>{label} · Portrait</SelectItem>
      <SelectItem value={`${id}-landscape`}>{label} · Landscape</SelectItem>
    </>
  );
}

function CustomSize({
  width,
  height,
  onSubmit,
}: {
  width: number;
  height: number;
  onSubmit: (width: number, height: number) => void;
}) {
  const widthInput = useRef<HTMLInputElement>(null);
  const heightInput = useRef<HTMLInputElement>(null);

  // Submit when focus leaves a field and the values are valid page sizes
  const commit = () => {
    const w = Number(widthInput.current?.value);
    const h = Number(heightInput.current?.value);
    const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 14400;
    if (valid(w) && valid(h)) onSubmit(w, h);
  };

  return (
    <div className="flex gap-1">
      <InputTiny
        ref={widthInput}
        label="W"
        tooltip="Page width (in points)"
        className="w-12"
        inputMode="numeric"
        defaultValue={width}
        onBlur={commit}
      />
      <InputTiny
        ref={heightInput}
        label="H"
        tooltip="Page height (in points)"
        className="w-12"
        inputMode="numeric"
        defaultValue={height}
        onBlur={commit}
      />
    </div>
  );
}
