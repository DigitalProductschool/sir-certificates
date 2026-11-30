import type { Route } from "./+types/org.program.$programId.templates.$templateId.preview[.png]";

import { requireAdminWithProgram } from "~/lib/auth.server";
import { prisma } from "~/lib/prisma.server";
import {
  generatePreviewOfTemplate,
  generateTemplateBackgroundPreview,
  generateTemplatePreviewUncached,
  generateTemplatePreviewWithoutBackground,
} from "~/lib/pdf.server";

export async function loader({ params, request }: Route.LoaderArgs) {
  await requireAdminWithProgram(request, Number(params.programId));

  const found = await prisma.template.findUnique({
    where: {
      id: Number(params.templateId),
      programId: Number(params.programId),
    },
  });

  if (!found) {
    throw new Response(null, {
      status: 404,
      statusText: "Not Found",
    });
  }

  // ?draft: the unpublished draft (if there is one) instead of the published
  // layout. Its previews are never stored on disk.
  const draft = new URL(request.url).searchParams.has("draft")
    ? found.draft
    : null;
  const template = draft
    ? {
        ...found,
        layout: draft.layout,
        qrcode: draft.qrcode ?? found.qrcode,
      }
    : found;

  const hideBackground = new URL(request.url).searchParams.has(
    "hideBackground",
  );
  // Only the background layer, e.g. below the texts of the canvas editor
  const backgroundOnly = new URL(request.url).searchParams.has(
    "backgroundOnly",
  );
  const preview = backgroundOnly
    ? await generateTemplateBackgroundPreview(template)
    : hideBackground
      ? await generateTemplatePreviewWithoutBackground(template)
      : draft
        ? await generateTemplatePreviewUncached(template)
        : await generatePreviewOfTemplate(template, true);

  if (!preview) {
    throw new Response(null, {
      status: 404,
      statusText: "Not Found",
    });
  }

  // Conversion for Typescript
  const previewBuffer = new Uint8Array(preview);

  return new Response(previewBuffer, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
    },
  });
}
