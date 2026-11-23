// Layer control of the canvas editor: a small collapsible list of the layers
// (background, QR code, text blocks), listed bottom-most layer first like the
// order in the template data, so new text blocks appear at the end of the list.
// Text blocks can be reordered by drag and drop: the list stays as it is while
// dragging, and a blue line shows where the layer would be dropped.
// Clicking a layer selects the element on the canvas.
import { useRef, useState } from "react";
import {
  Download,
  Image,
  Layers,
  LoaderCircle,
  PanelLeftClose,
  QrCode,
  Trash2,
  Type,
  Upload,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import { Switch } from "~/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

// A transparent 1x1 image, preloaded: browsers fall back to their own ghost
// for a drag image that is empty or not loaded yet
const emptyDragImage =
  typeof window === "undefined"
    ? null
    : Object.assign(new window.Image(1, 1), {
        src: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
      });

export type CanvasLayer = {
  id: string;
  kind: "qrcode" | "text";
  label: string;
  // Switched off (the QR code), so it is not on the page
  hidden?: boolean;
};

// The label of a text block layer: its text (cut off by the width of the list)
export function textLayerLabel(block: PrismaJson.TextBlock) {
  const text = block.lines
    .map((line) => line.text)
    .join(" ")
    .trim();
  return text === "" ? "Empty text" : text;
}

// Background PDF of the template: shown as buttons of the Background layer
export type CanvasBackground = {
  hasPdf: boolean;
  // The buttons are disabled
  busy: boolean;
  // An upload is in progress, through the button or by dropping a file
  uploading: boolean;
  downloadHref: string;
  onUpload: (file: File) => void;
};

export function CanvasLayers({
  layers,
  background,
  qrSettings,
  selectedId,
  onSelect,
  onHover,
  onReorder,
  onDelete,
}: {
  layers: CanvasLayer[];
  background: CanvasBackground;
  // Whether the QR code is on the page, switched in its row
  qrSettings: { show: boolean; onChange: (show: boolean) => void };
  selectedId: string | null;
  onSelect: (layer: CanvasLayer) => void;
  // The layer under the pointer (or with keyboard focus), null when none
  onHover: (id: string | null) => void;
  // Move a text layer to a position among the text layers: toIndex is the
  // index of the text layer it is dropped before (the number of text layers
  // to drop it at the end), counted before the layer is taken out
  onReorder: (id: string, toIndex: number) => void;
  // Remove a text layer
  onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const qrLayer = layers.find((layer) => layer.kind === "qrcode");
  const textLayers = layers.filter((layer) => layer.kind === "text");
  const draggingIndex = textLayers.findIndex((l) => l.id === draggingId);
  // Dropping next to where the layer already is changes nothing: no line
  const lineIndex =
    dropIndex === null ||
    dropIndex === draggingIndex ||
    dropIndex === draggingIndex + 1
      ? null
      : dropIndex;

  const endDrag = () => {
    setDraggingId(null);
    setDropIndex(null);
  };

  const layerButton = (layer: CanvasLayer) => (
    <button
      type="button"
      aria-current={layer.id === selectedId}
      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring ${layer.id === selectedId ? "bg-accent font-medium" : ""} ${layer.id === draggingId ? "opacity-50" : ""} ${layer.hidden ? "text-muted-foreground" : ""} ${layer.kind === "text" ? "pr-8" : layer.kind === "qrcode" ? "pr-12" : ""}`}
      onClick={() => onSelect(layer)}
      onPointerEnter={() => onHover(layer.id)}
      onPointerLeave={() => onHover(null)}
      onFocus={() => onHover(layer.id)}
      onBlur={() => onHover(null)}
    >
      {layer.kind === "qrcode" ? (
        <QrCode className="size-4 shrink-0" />
      ) : (
        <Type className="size-4 shrink-0" />
      )}
      <span className="truncate">{layer.label}</span>
    </button>
  );

  if (!open) {
    return (
      <div className="fixed left-3 top-[72px] z-20">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="bg-background shadow-xs"
              aria-label="Show layers"
              aria-expanded={false}
              onClick={() => setOpen(true)}
            >
              <Layers />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Show layers</TooltipContent>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="fixed left-3 top-[72px] z-20 w-[232px] cursor-default rounded-lg border bg-background p-1 shadow-md">
      <div className="flex items-center justify-between pl-2">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <Layers className="size-3.5" />
          Layers
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Hide layers"
          aria-expanded
          onClick={() => {
            setOpen(false);
            onHover(null);
          }}
        >
          <PanelLeftClose />
        </Button>
      </div>
      <ul className="mt-1 flex max-h-[40vh] flex-col overflow-y-auto">
        <li className="flex items-center gap-2 py-0.5 pl-2 pr-1 text-xs">
          <Image className="size-4 shrink-0" />
          <span className="grow">Background</span>
          {background.uploading && (
            <LoaderCircle
              className="size-3.5 shrink-0 animate-spin text-muted-foreground"
              role="status"
              aria-label="Uploading background"
            />
          )}
          {background.hasPdf && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6" asChild>
                  <a
                    href={background.downloadHref}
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
                disabled={background.busy}
                aria-label={
                  background.hasPdf ? "Replace background" : "Upload background"
                }
                onClick={() => fileInput.current?.click()}
              >
                <Upload className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {background.hasPdf ? "Replace background" : "Upload background"}
            </TooltipContent>
          </Tooltip>
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) background.onUpload(file);
              // The same file can be chosen again
              event.target.value = "";
            }}
          />
        </li>
        {qrLayer && (
          <li
            className="relative"
            // Dragging over the QR code drops above the first text layer
            onDragOver={(e) => {
              if (draggingId === null) return;
              e.preventDefault();
              setDropIndex(0);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (draggingId !== null && lineIndex !== null) {
                onReorder(draggingId, lineIndex);
              }
              endDrag();
            }}
          >
            {layerButton(qrLayer)}
            <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
              <Switch
                size="sm"
                checked={qrSettings.show}
                onCheckedChange={qrSettings.onChange}
                aria-label="Show QR code"
                title={qrSettings.show ? "Hide QR code" : "Show QR code"}
              />
            </div>
          </li>
        )}
        {textLayers.map((layer, i) => (
          <li
            key={layer.id}
            className="group relative"
            draggable
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", layer.id);
              // No drag ghost next to the cursor, the blue line is enough
              if (emptyDragImage)
                e.dataTransfer.setDragImage(emptyDragImage, 0, 0);
              setDraggingId(layer.id);
            }}
            onDragEnd={endDrag}
            onDragOver={(e) => {
              if (draggingId === null) return;
              e.preventDefault();
              const rect = e.currentTarget.getBoundingClientRect();
              setDropIndex(e.clientY < rect.top + rect.height / 2 ? i : i + 1);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (draggingId !== null && lineIndex !== null) {
                onReorder(draggingId, lineIndex);
              }
              endDrag();
            }}
          >
            {layerButton(layer)}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="absolute right-0.5 top-1/2 size-6 -translate-y-1/2 opacity-0 transition-none focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100"
                  aria-label={`Delete layer ${layer.label}`}
                  onClick={() => {
                    // The row goes away without a pointer leave event
                    onHover(null);
                    onDelete(layer.id);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">Delete layer</TooltipContent>
            </Tooltip>
            {lineIndex === i && <DropLine position="top" />}
            {lineIndex === i + 1 && i === textLayers.length - 1 && (
              <DropLine position="bottom" />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// The blue line between two layers where a dragged layer would be dropped. It
// overlays the edge of the row, inside it, so the list neither moves nor
// grows a scrollbar.
function DropLine({ position }: { position: "top" | "bottom" }) {
  return (
    <div
      className={`pointer-events-none absolute inset-x-1 h-0.5 rounded-full bg-blue-500 ${position === "top" ? "top-0" : "bottom-0"}`}
    />
  );
}
