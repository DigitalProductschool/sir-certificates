import type { Route } from "./+types/org.program.$programId.templates.$templateId.draft";

import { requireAdminWithProgram } from "~/lib/auth.server";
import { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/prisma.server";
import { parseTemplateLayoutForm } from "~/lib/schemas";
import { assertTemplateNotArchived } from "~/lib/template.server";
import { stableStringify } from "~/lib/utils";

// Autosave of the template editors. Only the draft is written: the published
// layout, its sample PDF and preview stay as they are, and updatedAt is not
// changed (it is set to its own value, otherwise @updatedAt would bump it).
//   intent=save:    layout, qrcode (JSON) become the draft. If they equal the
//                   published version, there is no draft.
//   intent=discard: removes the draft
// Failures are returned ({ ok: false, error }) and not thrown, so the editor
// can show a toast instead of an error page.
export async function action({ request, params }: Route.ActionArgs) {
  await requireAdminWithProgram(request, Number(params.programId));

  const id = Number(params.templateId);
  const programId = Number(params.programId);
  await assertTemplateNotArchived(id);

  const existing = await prisma.template.findUnique({
    where: { id, programId },
    select: { layout: true, qrcode: true, updatedAt: true },
  });
  if (!existing) {
    throw new Response(null, { status: 404, statusText: "Not Found" });
  }

  const formData = await request.formData();
  const intent = formData.get("intent");
  const keepUpdatedAt = { updatedAt: existing.updatedAt };

  if (intent === "discard") {
    try {
      await prisma.template.update({
        where: { id, programId },
        data: { draft: Prisma.DbNull, draftUpdatedAt: null, ...keepUpdatedAt },
      });
      return { ok: true as const };
    } catch {
      return { ok: false as const, error: "Could not discard the changes." };
    }
  }

  if (intent !== "save") {
    return { ok: false as const, error: "Unknown request." };
  }
  const parsed = parseTemplateLayoutForm({
    layout: formData.get("layout"),
    qrcode: formData.get("qrcode"),
  });
  if (parsed.error !== undefined) {
    return { ok: false as const, error: parsed.error };
  }

  const sameAsPublished =
    stableStringify(parsed.layout) === stableStringify(existing.layout) &&
    stableStringify(parsed.qrcode) === stableStringify(existing.qrcode);

  try {
    await prisma.template.update({
      where: { id, programId },
      data: sameAsPublished
        ? { draft: Prisma.DbNull, draftUpdatedAt: null, ...keepUpdatedAt }
        : { draft: parsed, draftUpdatedAt: new Date(), ...keepUpdatedAt },
    });
    return { ok: true as const };
  } catch {
    return { ok: false as const, error: "Could not save the changes." };
  }
}
