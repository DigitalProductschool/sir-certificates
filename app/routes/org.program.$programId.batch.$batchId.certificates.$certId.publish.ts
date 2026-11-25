import { redirect } from "react-router";
import type { Route } from "./+types/org.program.$programId.batch.$batchId.certificates.$certId.refresh";

import { requireAdminWithProgram } from "~/lib/auth.server";
import { prisma } from "~/lib/prisma.server";
import {
  generateCertificate,
  generatePreviewOfCertificate,
} from "~/lib/pdf.server";

export async function action({ request, params }: Route.ActionArgs) {
  await requireAdminWithProgram(request, Number(params.programId));

  // Only a certificate of this batch, and of this program: the admin check
  // above is for the program in the URL, so the certificate must belong to it
  const existing = await prisma.certificate.findFirst({
    where: {
      id: Number(params.certId),
      batchId: Number(params.batchId),
      batch: { programId: Number(params.programId) },
    },
    select: { id: true },
  });

  if (!existing) {
    throw new Response(null, {
      status: 404,
      statusText: "Not Found",
    });
  }

  const certificate = await prisma.certificate.update({
    where: {
      id: existing.id,
    },
    data: {
      publishedAt: new Date(),
    },
    include: {
      batch: true,
    },
  });

  const template = await prisma.template.findUniqueOrThrow({
    where: { id: certificate.templateId },
  });

  await generateCertificate(certificate.batch, certificate, template, false);
  await generatePreviewOfCertificate(certificate, false);

  return { certificate };
}

export async function loader({ params }: Route.LoaderArgs) {
  return redirect(
    `/org/program/${params.programId}/batch/${params.batchId}/certificates`,
  );
}
