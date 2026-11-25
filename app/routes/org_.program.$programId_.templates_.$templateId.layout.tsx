// Canvas-style alternative to the template layout editor (edit-layout).
//
// The trailing underscores in the file name opt this route out of the nested
// layouts (org -> sidebar, program, templates -> toolbar), so the page renders
// full screen. Program access is therefore checked here instead of in the
// parent route. The URL is /org/program/:programId/templates/:templateId/layout
//
// This file has the route (loader, header) and the editor state. The canvas
// itself is split into components:
// - canvas-viewport: panning and zooming, and the page they apply to
// - canvas-render: texts and QR code drawn in the browser (fonts, text layout)
// - canvas-elements: bounding boxes, handles, info boxes and the text editor
// - canvas-toolbar: tools and zoom control
// - canvas-layers: list of the layers, to select elements
import type { Route } from "./+types/org_.program.$programId_.templates_.$templateId.layout";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Link,
  isRouteErrorResponse,
  useFetcher,
  useNavigate,
  useRouteError,
} from "react-router";
import { ArrowLeft, Copy, Plus, Settings } from "lucide-react";

import {
  CanvasElement,
  BlockInfo,
  InlineTextEditor,
  QRCodeInfo,
  findBox,
  focusBox,
} from "~/components/canvas-elements";
import {
  QRCodeLayer,
  TextToken,
  placeTextBlock,
  textBlockBox,
  textExtent,
  useTextMeasurer,
} from "~/components/canvas-render";

import {
  CanvasLayers,
  textLayerLabel,
  type CanvasLayer,
} from "~/components/canvas-layers";
import { CanvasPage } from "~/components/canvas-page";
import { CanvasPdfDrop } from "~/components/canvas-pdf-drop";
import { CanvasToolbar } from "~/components/canvas-toolbar";
import {
  CSS_PX_PER_POINT,
  CanvasViewport,
  clamp,
  useCanvasView,
  type CanvasTool,
} from "~/components/canvas-viewport";
import { Button } from "~/components/ui/button";
import { parseTemplateLayoutForm } from "~/lib/schemas";
import { mergeSegments, type TextRange } from "~/lib/text-segments";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";

import { applyReplacements } from "~/lib/variables";
import { generateRandomId, stableStringify } from "~/lib/utils";
import { DiscardChangesDialog } from "~/components/discard-changes-dialog";
import { useToast } from "~/hooks/use-toast";
import { useDraftAutosave } from "~/hooks/use-draft-autosave";
import { requireAdminWithProgram } from "~/lib/auth.server";
import { prisma } from "~/lib/prisma.server";
import { getTemplateSampleReplacements, sampleQR } from "~/lib/pdf.server";
import { domain } from "~/lib/config.server";

export function meta({ data }: Route.MetaArgs) {
  return [{ title: `Template ${data?.template?.name}` }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdminWithProgram(request, Number(params.programId));

  const program = await prisma.program.findUnique({
    where: { id: Number(params.programId) },
    select: {
      id: true,
      name: true,
      templates: {
        select: { id: true, name: true, isArchived: true },
        orderBy: [{ isArchived: "asc" }, { name: "asc" }],
      },
    },
  });

  const template = await prisma.template.findUnique({
    where: {
      id: Number(params.templateId),
      programId: Number(params.programId),
    },
  });

  if (!program || !template) {
    throw new Response(null, { status: 404, statusText: "Not Found" });
  }

  // Same fallback as the classic editor, until all templates have QR settings
  const qrcode = template.qrcode ?? sampleQR;

  // The unpublished draft, if there is one; the editor starts from it
  const draft = template.draft
    ? {
        layout: template.draft.layout,
        qrcode: template.draft.qrcode ?? qrcode,
      }
    : null;
  const draftUpdatedAt = template.draftUpdatedAt?.toISOString() ?? null;

  // The font for new text blocks: the one of the first text in the layout, or
  // otherwise a regular weight typeface
  const fontsOf = (blocks: PrismaJson.TextBlock[]) =>
    blocks.flatMap((block) => block.lines.map((line) => line.font));
  const defaultFont =
    fontsOf(draft?.layout ?? template.layout)[0] ??
    (
      (await prisma.typeface.findFirst({
        where: { weight: 400 },
        orderBy: { name: "asc" },
        select: { name: true },
      })) ??
      (await prisma.typeface.findFirst({
        orderBy: { name: "asc" },
        select: { name: true },
      }))
    )?.name ??
    "";

  // All typefaces, for the font select of the toolbar. The editor loads the
  // font files of the ones in use only.
  const typefaces = await prisma.typeface.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, weight: true, style: true },
  });

  // Values for the variables in the texts, like in the preview image
  const sampleReplacements = getTemplateSampleReplacements(template);

  // Same length as the URL of a real certificate, so the QR code looks alike
  const qrUrl = `${domain}/view/00000000-0000-4000-8000-000000000000`;

  return {
    program,
    template,
    qrcode,
    draft,
    draftUpdatedAt,
    typefaces,
    defaultFont,
    sampleReplacements,
    qrUrl,
  };
}

// How far a block can be moved beyond the page edges, in points: half the page
// width to the left and right (see the move handle), and this much at the top
// and bottom
const OFF_PAGE_VERTICAL = 100;

// The Edit/Preview switch is hidden for now; the preview mode still works
// (set to true to show the switch again)
const SHOW_MODE_SWITCH = false;

// The editor state starts from the loaded template. The key restarts it when
// another template is selected, but not when the same template is saved.
export default function TemplateCanvasPage({
  loaderData,
}: Route.ComponentProps) {
  return <TemplateCanvas key={loaderData.template.id} {...loaderData} />;
}

function TemplateCanvas({
  program,
  template,
  qrcode: savedQrcode,
  draft,
  draftUpdatedAt,
  typefaces,
  defaultFont,
  sampleReplacements,
  qrUrl,
}: Route.ComponentProps["loaderData"]) {
  const navigate = useNavigate();
  const fetcher = useFetcher();
  const uploadFetcher = useFetcher();
  const canvas = useCanvasView(template.pageWidth, template.pageHeight);
  const { view, pixelsPerPoint } = canvas;

  // Edit: background from the server, texts and QR code drawn in the browser
  // with interactive elements. Preview: the complete server rendering.
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  // The text blocks being edited, and the one open in the inline text editor
  // (with the pointer position of the click to place the cursor, or null if
  // it was opened with the keyboard)
  const [layout, setLayout] = useState(draft?.layout ?? template.layout);
  const [selected, setSelected] = useState<{
    id: string;
    point: { x: number; y: number } | null;
  } | null>(null);
  const [qrSelected, setQrSelected] = useState(false);
  // The layer under the pointer in the layer list; its box is shown on the page
  const [hoveredLayerId, setHoveredLayerId] = useState<string | null>(null);
  // Active tool: select and drag, or click on the page to add a text block
  const [tool, setTool] = useState<CanvasTool>("select");
  // Blocks added in this session. Those that are left without text are dropped
  // (they are invisible and would be unreachable).
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
  // Set while the focus moves on from the editor with the Tab key
  const tabFromEditor = useRef(false);
  const widthAtStart = useRef(0);
  const resizeXAtStart = useRef(0);
  const positionAtStart = useRef({ x: 0, y: 0 });
  // The selection in the text editor (character offsets), for the font of the
  // word at the cursor. A change of the segments mounts the editor again
  // (editorVersion), which then restores the selection.
  const [editorSelection, setEditorSelection] = useState<
    (TextRange & { id: string }) | null
  >(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const [restoreSelection, setRestoreSelection] = useState<TextRange | null>(
    null,
  );
  const [qrcode, setQrcode] = useState(draft?.qrcode ?? savedQrcode);
  // Saved with neighbouring segments of the same font merged
  const withMergedSegments = (blocks: PrismaJson.TextBlock[]) =>
    blocks.map((block) => ({ ...block, lines: mergeSegments(block.lines) }));
  const layoutToSave = withMergedSegments(
    layout.filter(
      (block) =>
        !addedIds.has(block.id) ||
        block.id === selected?.id ||
        block.lines.some((line) => line.text.trim() !== ""),
    ),
  );
  const isDirty =
    stableStringify(layoutToSave) !==
      stableStringify(withMergedSegments(template.layout)) ||
    stableStringify(qrcode) !== stableStringify(savedQrcode);

  // Draft: the editor starts from the draft, if there is one, and autosaves
  // changes to it. Only "Save changes" makes them the saved (live) template.
  const stateKey = stableStringify({ layout: layoutToSave, qrcode });
  // The state as it was loaded (or switched to): nothing is saved before the
  // user changes it
  const [loadedKey, setLoadedKey] = useState(() =>
    stableStringify({
      layout: withMergedSegments(draft?.layout ?? template.layout),
      qrcode: draft?.qrcode ?? savedQrcode,
    }),
  );
  const publishedKey = stableStringify({
    layout: withMergedSegments(template.layout),
    qrcode: savedQrcode,
  });
  // What the editor shows: the published version while it is unchanged,
  // otherwise it is the draft
  const version = stateKey === publishedKey ? "published" : "draft";
  const templatePath = `/org/program/${program.id}/templates/${template.id}`;
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  // Replaces the background PDF, through the action of the classic editor route
  const uploadBackground = (file: File) => {
    const formData = new FormData();
    formData.set("pdf", file);
    uploadFetcher.submit(formData, {
      method: "POST",
      encType: "multipart/form-data",
      action: `${templatePath}/edit-layout`,
    });
  };
  const canUploadBackground =
    !template.isArchived && uploadFetcher.state === "idle";
  // The other background and page size changes, through the same action
  const changeBackground = (data: Record<string, string | number>) =>
    uploadFetcher.submit(data, {
      method: "POST",
      action: `${templatePath}/edit-layout`,
    });
  // Whether the background is drawn in the editor (it is not saved)
  const [showBackground, setShowBackground] = useState(true);

  // Copy and paste of the layout (texts and QR code), like in the classic editor
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const [pasted, setPasted] = useState(false);
  const copyLayout = async () => {
    const clipText = JSON.stringify(
      { mime: "x-certiffy/template-layout", layout: layoutToSave, qrcode },
      null,
      2,
    );
    await navigator.clipboard.writeText(clipText);
    setCopied(true);
    setTimeout(() => setCopied(false), 500);
  };
  const pasteLayout = async () => {
    let parsed: ReturnType<typeof parseTemplateLayoutForm> | null = null;
    try {
      const decoded = JSON.parse(await navigator.clipboard.readText());
      if (decoded?.mime === "x-certiffy/template-layout") {
        parsed = parseTemplateLayoutForm({
          layout: JSON.stringify(decoded.layout),
          qrcode: JSON.stringify(decoded.qrcode),
        });
      }
    } catch {
      /* not a layout: reported below */
    }
    if (!parsed || parsed.error !== undefined) {
      toast({
        title: "🔴 Paste layout failed",
        description:
          "No valid layout definition found while trying to paste the layout from the clipboard.",
      });
      return;
    }
    // The autosave stores the change, like any other
    setLayout(parsed.layout);
    setQrcode(parsed.qrcode);
    setAddedIds(new Set());
    setSelected(null);
    setQrSelected(false);
    setPasted(true);
    setTimeout(() => setPasted(false), 500);
  };
  const autosave = useDraftAutosave({
    action: `${templatePath}/draft`,
    // The same as published is no draft
    target: stateKey === publishedKey ? null : { layout: layoutToSave, qrcode },
    saved: stableStringify(draft),
    enabled: stateKey !== loadedKey && !template.isArchived,
  });
  // Loads the published version or the draft into the editor
  const loadVersion = (source: {
    layout: PrismaJson.TextBlock[];
    qrcode: PrismaJson.QRCode;
  }) => {
    setLayout(source.layout);
    setQrcode(source.qrcode);
    setAddedIds(new Set());
    setSelected(null);
    setQrSelected(false);
    setLoadedKey(
      stableStringify({
        layout: withMergedSegments(source.layout),
        qrcode: source.qrcode,
      }),
    );
  };

  // Dragging the canvas deselects, except with the text tool
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool === "text") return;
    if (canvas.startPan(e)) {
      setSelected(null);
      setQrSelected(false);
    }
  };
  // With the text tool, a click on the page adds a text block there, and opens
  // it in the editor. The tool is used once. The click is the bottom left
  // corner of the bounding box (like the origin of the page); the block's y is
  // the baseline of its first line.
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== "text" || !view || !canvas.viewportRef.current) return;
    const rect = canvas.viewportRef.current.getBoundingClientRect();
    const pageX = (e.clientX - rect.left - view.x) / pixelsPerPoint;
    const pageY = (e.clientY - rect.top - view.y) / pixelsPerPoint;
    if (
      pageX < 0 ||
      pageX > template.pageWidth ||
      pageY < 0 ||
      pageY > template.pageHeight
    ) {
      return;
    }
    const size = 12;
    const block: PrismaJson.TextBlock = {
      id: generateRandomId(),
      // The line of the bounding box is drawn 3px outside the block, on screen
      // (see CanvasElement). It, not the block, is at the click.
      x: Math.round(pageX + 3 / pixelsPerPoint),
      // The bottom of the block is a quarter of the font size below the baseline
      y: Math.round(
        template.pageHeight - pageY + 3 / pixelsPerPoint + size * 0.25,
      ),
      size,
      align: "left",
      color: [0, 0, 0],
      lines: [{ id: generateRandomId(), font: defaultFont, text: "" }],
    };
    setLayout((current) => [...current, block]);
    setAddedIds((current) => new Set(current).add(block.id));
    setSelected({ id: block.id, point: null });
    setTool("select");
  };

  const changeTool = (next: CanvasTool) => {
    setTool(next);
    if (next === "text") {
      setSelected(null);
      setQrSelected(false);
    }
  };

  // Keyboard shortcuts for the tools: T for add text (when nothing is
  // selected), V for select and drag (when in add text). Not while typing in
  // a field or the text editor.
  const nothingSelected = selected === null && !qrSelected;
  const canAddText = mode === "edit" && defaultFont !== "";
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (
        (e.target as Element).closest(
          "input, textarea, select, [contenteditable]",
        )
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "t" && tool === "select" && nothingSelected && canAddText) {
        setTool("text");
      } else if (key === "v" && tool === "text") {
        setTool("select");
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [tool, nothingSelected, canAddText]);

  // Escape closes the inline text editor, or the text tool
  const hasSelection = selected !== null || qrSelected || tool === "text";
  useEffect(() => {
    if (!hasSelection) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const editor =
        document.activeElement?.closest<HTMLElement>("[data-editor]");
      setSelected(null);
      setQrSelected(false);
      setTool("select");
      if (editor) focusBox(editor.dataset.editor!);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [hasSelection]);

  // New position of an element dragged by (dx, dy) screen pixels from where it
  // was. PDF coordinates grow upwards, the screen downwards.
  const movedPosition = (dx: number, dy: number) => ({
    x: clamp(
      Math.round(positionAtStart.current.x + dx / pixelsPerPoint),
      -template.pageWidth / 2,
      template.pageWidth * 1.5,
    ),
    y: clamp(
      Math.round(positionAtStart.current.y - dy / pixelsPerPoint),
      -OFF_PAGE_VERTICAL,
      template.pageHeight + OFF_PAGE_VERTICAL,
    ),
  });

  // The font files are loaded for the fonts in the layout (and for new blocks),
  // and for a font when it is chosen
  const fontsInUse = [
    ...new Set([
      defaultFont,
      ...layout.flatMap((b) => b.lines.map((l) => l.font)),
    ]),
  ]
    .sort()
    .join("\n");
  const typefacesInUse = useMemo(
    () => typefaces.filter((t) => fontsInUse.split("\n").includes(t.name)),
    [typefaces, fontsInUse],
  );
  const measurer = useTextMeasurer(typefacesInUse);
  const selectedBlock = layout.find((b) => b.id === selected?.id);

  // Texts show sample data for their variables, except the one being edited
  const placedBlocks = layout.flatMap((raw) => {
    const block =
      raw.id === selected?.id
        ? raw
        : {
            ...raw,
            lines: raw.lines.map((line) => ({
              ...line,
              text: applyReplacements(line.text, sampleReplacements),
            })),
          };
    const lines = placeTextBlock(block, template.pageWidth, measurer);
    const box = textBlockBox(block, lines);
    return [{ block, lines, box }];
  });

  // Layers, bottom-most first (listed below the background): the QR code is
  // drawn first, then the texts in the order of the layout, later ones over
  // earlier ones
  const layers: CanvasLayer[] = [
    {
      id: "qrcode",
      kind: "qrcode" as const,
      label: "QR code",
      hidden: !qrcode.show,
    },
    ...layout.map((block) => ({
      id: block.id,
      kind: "text" as const,
      label: textLayerLabel(block),
    })),
  ];

  // Removes a text block; the autosave stores the change
  const deleteLayer = (id: string) => {
    setLayout((current) => current.filter((b) => b.id !== id));
    if (selected?.id === id) setSelected(null);
  };

  // Moves a text block before the block at toIndex of the layout (the end of
  // the layout if toIndex is its length)
  const reorderLayer = (id: string, toIndex: number) => {
    setLayout((current) => {
      const from = current.findIndex((b) => b.id === id);
      if (from === -1) return current;
      const next = current.filter((b) => b.id !== id);
      next.splice(toIndex > from ? toIndex - 1 : toIndex, 0, current[from]);
      return next;
    });
  };

  // Selects the element of a layer like a click on it does, and moves the
  // canvas to it if it is offscreen
  const selectLayer = (layer: CanvasLayer) => {
    if (layer.kind === "qrcode") {
      // Not on the page while it is switched off
      if (!qrcode.show) return;
      setSelected(null);
      setQrSelected(true);
      // The QR code is deselected when its box loses the focus
      focusBox("qrcode");
      canvas.revealRect({
        x: qrcode.x,
        y: template.pageHeight - qrcode.y - qrcode.width,
        width: qrcode.width,
        height: qrcode.width,
      });
      return;
    }
    setQrSelected(false);
    setSelected({ id: layer.id, point: null });
    const placed = placedBlocks.find(({ block }) => block.id === layer.id);
    const block = placed?.block;
    if (!block) return;
    // A block without text has no box, use the one shown while it is edited
    const box = placed.box ?? {
      x: block.x,
      top: block.y + block.size * 0.8,
      width: block.maxWidth ?? block.size,
      height: block.size * 1.05,
    };
    canvas.revealRect({
      x: box.x,
      y: template.pageHeight - box.top,
      width: box.width,
      height: box.height,
    });
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#fafafa]">
      {/* Sticky header; transparent, so only the controls cover the canvas */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-center gap-2 p-3">
        <div className="pointer-events-none flex flex-1 items-center gap-2 [&>*]:pointer-events-auto">
          <Button
            variant="outline"
            className="h-10 bg-background shadow-xs"
            asChild
          >
            <Link to={`${templatePath}/edit-layout`}>
              <ArrowLeft />
              <span className="max-w-40 truncate">{program.name}</span>
            </Link>
          </Button>
        </div>

        <div className="pointer-events-none grid grid-cols-[1fr_auto_1fr] items-center gap-2 [&>*]:pointer-events-auto">
          <div className="flex items-center justify-end gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="bg-background"
                  asChild
                >
                  <Link
                    to={`/org/program/${program.id}/templates/create`}
                    aria-label="Add template"
                  >
                    <Plus />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Add template</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="bg-background"
                  asChild
                >
                  <Link
                    to={`${templatePath}/duplicate`}
                    aria-label="Duplicate template"
                  >
                    <Copy />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Duplicate template</TooltipContent>
            </Tooltip>
          </div>
          <Select
            key={template.id}
            defaultValue={String(template.id)}
            onValueChange={(value) =>
              navigate(`/org/program/${program.id}/templates/${value}/layout`)
            }
          >
            <SelectTrigger className="w-[286px] bg-background">
              <SelectValue placeholder="Select a template" />
            </SelectTrigger>
            <SelectContent>
              {program.templates
                .filter((t) => !t.isArchived)
                .map((t) => (
                  <SelectItem key={t.id} value={String(t.id)}>
                    {t.name}
                  </SelectItem>
                ))}
              {program.templates.some((t) => t.isArchived) && (
                <>
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>Archive</SelectLabel>
                    {program.templates
                      .filter((t) => t.isArchived)
                      .map((t) => (
                        <SelectItem key={t.id} value={String(t.id)}>
                          {t.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </>
              )}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="bg-background"
                  asChild
                >
                  <Link
                    to={`${templatePath}/edit-meta`}
                    aria-label="Edit template settings"
                  >
                    <Settings />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                Edit template settings
              </TooltipContent>
            </Tooltip>
            {SHOW_MODE_SWITCH && (
              <ToggleGroup
                type="single"
                variant="outline"
                value={mode}
                onValueChange={(value) => {
                  if (value !== "edit" && value !== "preview") return;
                  setSelected(null);
                  setQrSelected(false);
                  setTool("select");
                  setHoveredLayerId(null);
                  setMode(value);
                }}
                className="bg-background"
                aria-label="Mode"
              >
                <ToggleGroupItem value="edit" className="px-3">
                  Edit
                </ToggleGroupItem>
                <ToggleGroupItem value="preview" className="px-3">
                  Preview
                </ToggleGroupItem>
              </ToggleGroup>
            )}
          </div>
        </div>

        <div className="pointer-events-none flex flex-1 items-center justify-end gap-2 [&>*]:pointer-events-auto">
          {/* Always in the layout, so the buttons next to it do not move when it
            appears; shown as soon as the template differs from the saved one,
            not only once the autosave has stored a draft */}
          <Button
            type="button"
            variant="outline"
            aria-hidden={!(isDirty || draft)}
            tabIndex={isDirty || draft ? 0 : -1}
            disabled={!(isDirty || draft)}
            className={`bg-background transition-opacity duration-150 ${isDirty || draft ? "opacity-100" : "pointer-events-none opacity-0"}`}
            onClick={() => setConfirmingDiscard(true)}
          >
            Discard changes
          </Button>
          <DiscardChangesDialog
            open={confirmingDiscard}
            onOpenChange={setConfirmingDiscard}
            onConfirm={() => {
              autosave.discard();
              loadVersion({ layout: template.layout, qrcode: savedQrcode });
            }}
          />

          {/* Publishes through the action of the classic editor route */}
          <fetcher.Form method="POST" action={`${templatePath}/edit-layout`}>
            <input
              type="hidden"
              name="layout"
              value={JSON.stringify(layoutToSave)}
            />
            <input type="hidden" name="qrcode" value={JSON.stringify(qrcode)} />
            <Button
              type="submit"
              variant={isDirty ? "default" : "outline"}
              className={isDirty ? "" : "bg-background"}
              disabled={fetcher.state !== "idle"}
            >
              Save changes
            </Button>
          </fetcher.Form>
        </div>
      </header>

      <CanvasViewport
        canvas={canvas}
        tool={tool}
        onClick={onClick}
        onPointerDown={onPointerDown}
      >
        {showBackground && (
          <img
            className="absolute inset-0 size-full select-none"
            draggable={false}
            src={`/org/program/${program.id}/templates/${template.id}/preview.png?backgroundOnly&t=${template.updatedAt}`}
            alt="Background of the template"
          />
        )}

        {mode === "edit" && (
          <>
            {/* Texts and QR code are positioned in PDF points, so they are
                  drawn in a layer of that size, scaled to the real page size.
                  PDF coordinates start at the bottom left, CSS at the top
                  left. */}
            <div
              className="pointer-events-none absolute left-0 top-0 origin-top-left"
              style={{
                width: template.pageWidth,
                height: template.pageHeight,
                transform: `scale(${CSS_PX_PER_POINT})`,
              }}
            >
              {qrcode.show && (
                <QRCodeLayer
                  qrcode={qrcode}
                  url={qrUrl}
                  pageHeight={template.pageHeight}
                />
              )}
              {placedBlocks.map(({ block, lines }) =>
                block.id === selected?.id
                  ? null
                  : lines.map((line, i) =>
                      line.tokens.map((token, j) =>
                        token.isSpace ? null : (
                          <TextToken
                            key={`${block.id}-${i}-${j}`}
                            token={token}
                            block={block}
                            baseline={line.baseline}
                            pageHeight={template.pageHeight}
                            measurer={measurer}
                          />
                        ),
                      ),
                    ),
              )}
              {selectedBlock && selected && (
                <InlineTextEditor
                  key={`${selectedBlock.id}-${editorVersion}`}
                  block={selectedBlock}
                  restoreSelection={restoreSelection}
                  onSelectionChange={(range) => {
                    setRestoreSelection(null);
                    setEditorSelection((current) =>
                      current?.id === selectedBlock.id &&
                      current.start === range.start &&
                      current.end === range.end
                        ? current
                        : { id: selectedBlock.id, ...range },
                    );
                  }}
                  point={selected.point}
                  pageWidth={template.pageWidth}
                  pageHeight={template.pageHeight}
                  measurer={measurer}
                  defaultFont={defaultFont}
                  onTab={() => {
                    // The browser moves the focus on from the bounding box of
                    // this block. If that lands on another text block, it
                    // opens in the editor too (see onFocus below).
                    findBox(selectedBlock.id)?.focus();
                    tabFromEditor.current = true;
                    setTimeout(() => (tabFromEditor.current = false), 0);
                    setSelected(null);
                  }}
                  onClose={() => {
                    setSelected(null);
                    focusBox(selectedBlock.id);
                  }}
                  onChange={(lines) =>
                    setLayout((current) =>
                      current.map((b) =>
                        b.id === selectedBlock.id ? { ...b, lines } : b,
                      ),
                    )
                  }
                />
              )}
            </div>

            {/* Interactive elements. Positions are percentages of the page,
                  so they follow the page size at any zoom. */}
            {/* With the text tool, clicks go through to the page */}
            <div
              className={`contents ${tool === "text" ? "pointer-events-none" : ""}`}
            >
              {qrcode.show && (
                <CanvasElement
                  id="qrcode"
                  label="QR code"
                  selected={qrSelected}
                  highlighted={hoveredLayerId === "qrcode"}
                  onSelect={() => {
                    setSelected(null);
                    setQrSelected(true);
                  }}
                  onFocus={() => {
                    // Like text blocks, it opens when the focus comes from the editor
                    if (tabFromEditor.current && !qrSelected) {
                      setSelected(null);
                      setQrSelected(true);
                    }
                  }}
                  onBlur={() => setQrSelected(false)}
                  onMoveElement={{
                    onStart: () => {
                      positionAtStart.current = { x: qrcode.x, y: qrcode.y };
                    },
                    onMove: (dx, dy) =>
                      setQrcode((current) => ({
                        ...current,
                        ...movedPosition(dx, dy),
                      })),
                  }}
                  left={qrcode.x / template.pageWidth}
                  top={
                    (template.pageHeight - qrcode.y - qrcode.width) /
                    template.pageHeight
                  }
                  width={qrcode.width / template.pageWidth}
                  height={qrcode.width / template.pageHeight}
                >
                  {qrSelected && (
                    <QRCodeInfo
                      qrcode={qrcode}
                      onChange={(changes) =>
                        setQrcode((current) => ({ ...current, ...changes }))
                      }
                    />
                  )}
                </CanvasElement>
              )}
              {placedBlocks.map(({ block, lines, box }) => {
                const isSelected = block.id === selected?.id;
                // A block without text is still shown while it is edited
                const shown =
                  box ??
                  (isSelected
                    ? {
                        x: block.x,
                        top: block.y + block.size * 0.8,
                        width: block.maxWidth ?? block.size,
                        height: block.size * 1.05,
                      }
                    : null);
                if (!shown) return null;
                return (
                  <CanvasElement
                    key={block.id}
                    id={block.id}
                    label="Text block"
                    selected={isSelected}
                    highlighted={block.id === hoveredLayerId}
                    onResizeWidth={{
                      // A block without maxWidth starts at the size of its text,
                      // where it is: its X is then the left edge of the text,
                      // so nothing moves when the width is set
                      onStart: () => {
                        resizeXAtStart.current =
                          block.maxWidth === undefined ? shown.x : block.x;
                        widthAtStart.current = shown.width;
                      },
                      onMove: (distance) => {
                        const x = resizeXAtStart.current;
                        const maxWidth = clamp(
                          Math.round(
                            widthAtStart.current + distance / pixelsPerPoint,
                          ),
                          block.size,
                          template.pageWidth - x,
                        );
                        setLayout((current) =>
                          current.map((b) =>
                            b.id === block.id ? { ...b, x, maxWidth } : b,
                          ),
                        );
                      },
                    }}
                    onMoveElement={{
                      onStart: () => {
                        positionAtStart.current = { x: block.x, y: block.y };
                      },
                      onMove: (dx, dy) => {
                        const { x, y } = movedPosition(dx, dy);
                        setLayout((current) =>
                          current.map((b) =>
                            b.id === block.id ? { ...b, x, y } : b,
                          ),
                        );
                      },
                    }}
                    onSelect={(point) => {
                      setQrSelected(false);
                      setSelected({ id: block.id, point });
                    }}
                    onFocus={() => {
                      if (tabFromEditor.current && !isSelected) {
                        setQrSelected(false);
                        setSelected({ id: block.id, point: null });
                      }
                    }}
                    left={shown.x / template.pageWidth}
                    top={
                      (template.pageHeight - shown.top) / template.pageHeight
                    }
                    width={shown.width / template.pageWidth}
                    height={shown.height / template.pageHeight}
                  >
                    {isSelected && (
                      <BlockInfo
                        block={block}
                        typefaces={typefaces}
                        selection={
                          editorSelection?.id === block.id
                            ? editorSelection
                            : null
                        }
                        textBox={textExtent(lines)}
                        pageWidth={template.pageWidth}
                        onChange={(changes, restore) => {
                          if (changes.lines) {
                            // Segments changed: the editor is mounted again
                            setRestoreSelection(restore ?? editorSelection);
                            setEditorVersion((version) => version + 1);
                          }
                          setLayout((current) =>
                            current.map((b) =>
                              b.id === block.id ? { ...b, ...changes } : b,
                            ),
                          );
                        }}
                      />
                    )}
                  </CanvasElement>
                );
              })}
            </div>
          </>
        )}

        {mode === "preview" && (
          <img
            className="absolute inset-0 size-full select-none"
            draggable={false}
            src={`/org/program/${program.id}/templates/${template.id}/preview.png?${draft && version === "draft" ? `draft&t=${draftUpdatedAt}` : `t=${template.updatedAt}`}`}
            alt="Preview of the template"
          />
        )}
      </CanvasViewport>

      <CanvasPdfDrop
        enabled={mode === "edit" && canUploadBackground}
        onDrop={uploadBackground}
      />

      {mode === "edit" && (
        // The panels at the left, one above the other. Only the panels take
        // pointer events, not the space between them.
        <div className="pointer-events-none fixed left-3 top-[72px] z-20 flex flex-col items-start gap-2 [&>*]:pointer-events-auto">
          <CanvasPage
            pageWidth={template.pageWidth}
            pageHeight={template.pageHeight}
            backgroundBytes={template.backgroundBytes}
            showBackground={showBackground}
            onShowBackgroundChange={setShowBackground}
            // Archived templates are read-only
            busy={uploadFetcher.state !== "idle" || template.isArchived}
            uploading={uploadFetcher.state !== "idle"}
            downloadHref={`${templatePath}/background.pdf`}
            onUpload={uploadBackground}
            onRemoveBackground={() =>
              changeBackground({ intent: "reset-background" })
            }
            onSizeChange={(pageWidth, pageHeight) =>
              changeBackground({ intent: "blank-size", pageWidth, pageHeight })
            }
          />
          <CanvasLayers
            layers={layers}
            qrSettings={{
              show: qrcode.show,
              onChange: (show) => {
                setQrcode((current) => ({ ...current, show }));
                if (!show) setQrSelected(false);
              },
            }}
            selectedId={qrSelected ? "qrcode" : (selected?.id ?? null)}
            onSelect={selectLayer}
            onHover={setHoveredLayerId}
            onReorder={reorderLayer}
            onDelete={deleteLayer}
            onCopy={copyLayout}
            onPaste={pasteLayout}
            copied={copied}
            pasted={pasted}
            pasteDisabled={template.isArchived}
          />
        </div>
      )}

      <CanvasToolbar
        tool={tool}
        onToolChange={changeTool}
        textToolDisabled={mode === "preview" || defaultFont === ""}
        zoom={view?.zoom}
        onStepZoom={canvas.stepZoom}
        onFit={canvas.fitToWindow}
      />
    </div>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "Unknown error";

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center gap-4 px-4">
      <h1>{message}</h1>
      <Button variant="outline" asChild>
        <Link to="/org">Back to admin area</Link>
      </Button>
    </div>
  );
}
