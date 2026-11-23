import { useEffect, useRef } from "react";
import { useFetcher } from "react-router";

import { useToast } from "~/hooks/use-toast";
import { stableStringify } from "~/lib/utils";

export type DraftTarget = {
  layout: PrismaJson.TextBlock[];
  qrcode: PrismaJson.QRCode;
};

function toFormData(target: DraftTarget | null) {
  const formData = new FormData();
  if (target === null) {
    formData.set("intent", "discard");
  } else {
    formData.set("intent", "save");
    formData.set("layout", JSON.stringify(target.layout));
    formData.set("qrcode", JSON.stringify(target.qrcode));
  }
  return formData;
}

// Autosave of the template editors: sends the layout and QR code to the draft
// route of the template once they stopped changing for `delay` ms. `target` is
// what the draft should be (null: no draft, when it is the same as published),
// `saved` the stableStringify of the draft as loaded from the server. Nothing
// is sent while `enabled` is false (before the user changed anything), or when
// target is what is saved already. Unsent changes are sent when the page is
// left.
export function useDraftAutosave({
  action,
  target,
  saved,
  enabled,
  delay = 1500,
}: {
  action: string;
  target: DraftTarget | null;
  saved: string;
  enabled: boolean;
  delay?: number;
}) {
  const fetcher = useFetcher<{ ok: boolean; error?: string }>();
  const { toast } = useToast();
  const targetKey = stableStringify(target);
  const pending = enabled && targetKey !== saved;

  // The latest values, for the timer and for leaving the page
  const latest = useRef<{ target: DraftTarget | null; pending: boolean }>({
    target,
    pending: false,
  });
  useEffect(() => {
    latest.current = { target, pending };
  });

  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(
      () =>
        fetcher.submit(toFormData(latest.current.target), {
          method: "post",
          action,
        }),
      delay,
    );
    return () => clearTimeout(timer);
  }, [pending, targetKey, delay, action, fetcher]);

  // Failed saves are reported, successful ones are silent
  const result = fetcher.data;
  useEffect(() => {
    if (result?.ok === false) {
      toast({
        title: "🔴 Could not save your changes automatically",
        description: result.error,
      });
    }
  }, [result, toast]);

  useEffect(() => {
    const flush = () => {
      if (!latest.current.pending) return;
      latest.current.pending = false;
      navigator.sendBeacon(action, toFormData(latest.current.target));
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [action]);

  const discard = () => {
    // Nothing unsent is left after discarding
    latest.current.pending = false;
    fetcher.submit(toFormData(null), { method: "post", action });
  };

  return { discard };
}
