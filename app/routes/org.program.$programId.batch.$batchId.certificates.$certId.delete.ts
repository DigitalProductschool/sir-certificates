import type { Route } from "./+types/org.program.$programId.batch.$batchId.certificates.$certId.delete";
import { redirect } from "react-router";
import { requireAdminWithProgram } from "~/lib/auth.server";
import { deleteCertificate } from "~/lib/pdf.server";
import { prisma } from "~/lib/prisma.server";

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
    throw new Response(null, { status: 404, statusText: "Not Found" });
  }

  await deleteCertificate(existing.id);

  return redirect(
    `/org/program/${params.programId}/batch/${params.batchId}/certificates`,
  );
}

export async function loader({ params }: Route.LoaderArgs) {
  return redirect(
    `/org/program/${params.programId}/batch/${params.batchId}/certificates`,
  );
}

// @todo improve user-facing error handling with an ErrorBoundary and a Dialog
