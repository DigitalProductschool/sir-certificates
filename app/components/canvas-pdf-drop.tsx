// Drop target for replacing the background of the template in the canvas
// editor: while a PDF is dragged into the browser (other files and drags are
// ignored), the window gets an outline and a message above the zoom toolbar.
import { useEffect, useRef, useState } from "react";

const isPdf = (item: DataTransferItem) =>
  item.kind === "file" && item.type === "application/pdf";

export function CanvasPdfDrop({
  enabled,
  onDrop,
}: {
  enabled: boolean;
  onDrop: (file: File) => void;
}) {
  const [active, setActive] = useState(false);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  });

  useEffect(() => {
    if (!enabled) return;
    // dragenter and dragleave also fire for every element on the way
    let depth = 0;
    const hasPdf = (e: DragEvent) =>
      Array.from(e.dataTransfer?.items ?? []).some(isPdf);
    const onEnter = (e: DragEvent) => {
      if (!hasPdf(e)) return;
      e.preventDefault();
      depth++;
      setActive(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasPdf(e)) return;
      // Allows the drop
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    };
    const onLeave = (e: DragEvent) => {
      if (!hasPdf(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setActive(false);
    };
    const onDropEvent = (e: DragEvent) => {
      if (!hasPdf(e)) return;
      e.preventDefault();
      depth = 0;
      setActive(false);
      const file = Array.from(e.dataTransfer?.files ?? []).find(
        (f) => f.type === "application/pdf",
      );
      if (file) onDropRef.current(file);
    };
    document.addEventListener("dragenter", onEnter);
    document.addEventListener("dragover", onOver);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("drop", onDropEvent);
    return () => {
      document.removeEventListener("dragenter", onEnter);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("drop", onDropEvent);
    };
  }, [enabled]);

  if (!enabled || !active) return null;
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0.5 z-40 rounded-lg border-[3px] border-[#0d99ff]"
      />
      <div
        role="status"
        className="pointer-events-none fixed bottom-[72px] left-1/2 z-40 -translate-x-1/2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground shadow-md"
      >
        Drop the PDF here to replace the background
      </div>
    </>
  );
}
