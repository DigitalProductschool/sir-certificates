import type { Route } from "./+types/view.$certUuid_.share";
import { useState } from "react";
import { Link, useLocation, useRouteLoaderData } from "react-router";
import Markdown from "markdown-to-jsx/react";
import { ClipboardCopy, ClipboardCheck, SquareUserRound } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { SidebarTrigger } from "~/components/ui/sidebar";
import { domain } from "~/lib/config.server";
import { requireUserId, getUser } from "~/lib/auth.server";
import { prisma } from "~/lib/prisma.server";
import { replaceVariables } from "~/lib/variables";
import { defaultOgDescription, defaultOgTitle } from "~/lib/social-defaults";
import { ErrorPublic } from "~/components/error-public";

export function meta() {
  return [{ title: "Share certificate" }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireUserId(request);
  const user = await getUser(request);

  const certificate = await prisma.certificate.findUnique({
    where: {
      uuid: params.certUuid,
      publishedAt: {
        not: null,
      },
    },
    select: {
      uuid: true,
      firstName: true,
      lastName: true,
      email: true,
      teamName: true,
      createdAt: true,
      publishedAt: true,
      updatedAt: true,
      batch: {
        select: {
          name: true,
          startDate: true,
          endDate: true,
          program: {
            select: {
              name: true,
              about: true,
              achievement: true,
              website: true,
              socialPreview: {
                select: {
                  imageWidth: true,
                  imageHeight: true,
                  linkedinOrganizationId: true,
                  ogTitle: true,
                  ogDescription: true,
                },
              },
            },
          },
        },
      },
      template: {
        select: {
          locale: true,
        },
      },
    },
  });

  if (!certificate) {
    throw new Response(null, {
      status: 404,
      statusText: "Not Found",
    });
  }

  if (user?.email !== certificate.email) {
    throw new Response(null, {
      status: 403,
      statusText: "Forbidden",
    });
  }

  const social = certificate.batch.program.socialPreview;

  if (!social) {
    throw new Response(null, {
      status: 404,
      statusText: "Not Found",
    });
  }

  return { certificate, social, domain };
}

export default function ViewCertificateShare({
  loaderData,
}: Route.ComponentProps) {
  const { certificate, social, domain } = loaderData;
  // @todo figure out if useRouteLoaderData can by typed
  const { user, org } = useRouteLoaderData("routes/view");
  const { pathname } = useLocation();
  const [copiedToClipboard, setCopiedToClipboard] = useState(false);

  const certificateUrl = `${domain}/view/${certificate.uuid}`;

  const hasImage = Boolean(social.imageWidth && social.imageHeight);

  const linkedInAddParams = new URLSearchParams({
    startTask: "CERTIFICATION_NAME",
    name: certificate.batch.program.name,
    ...(social.linkedinOrganizationId
      ? { organizationId: social.linkedinOrganizationId }
      : { organizationName: org?.name ?? "" }),
    issueYear: String(certificate.publishedAt!.getFullYear()),
    issueMonth: String(certificate.publishedAt!.getMonth() + 1),
    certUrl: certificateUrl,
    certId: certificate.uuid,
  });
  const linkedInAddUrl = `https://www.linkedin.com/profile/add?${linkedInAddParams}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(certificateUrl);
      setCopiedToClipboard(true);
      setTimeout(() => setCopiedToClipboard(false), 3000);
    } catch (error) {
      console.error(error);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 min-h-screen">
      <div className="flex flex-col px-4 py-3 grow">
        <header className="flex items-center h-14 gap-4 border-b sm:static sm:h-auto sm:border-0 sm:bg-transparent ">
          {user ? (
            <SidebarTrigger className="-ml-1" />
          ) : (
            <span className="w-5"></span>
          )}
          <span className="text-sm">
            <b>{certificate.batch.program.name}</b> &mdash;{" "}
            {certificate.batch.name}
          </span>
        </header>

        <section className="flex flex-col p-8 gap-4 grow">
          <h1 className="text-5xl font-bold mb-4">Share your certificate</h1>

          <p>
            Tell the world about your achievements and share your certificate on
            LinkedIn or other social media.
          </p>

          {hasImage && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <Button asChild>
                <Link to="/user/photo" state={{ fromPath: pathname }}>
                  <SquareUserRound />
                  {user.photo ? "Change" : "Add"} photo
                </Link>
              </Button>
              {!user.photo && (
                <img
                  src="/assets/scribble-add-photo.svg"
                  alt="Add yourself to the preview here"
                  className="ml-[75px] w-[60%] sm:w-[40%]"
                />
              )}
            </div>
          )}

          <Card className="max-w-[650px]">
            <CardHeader>
              <CardTitle className="text-xl">
                {replaceVariables(
                  social.ogTitle || defaultOgTitle,
                  certificate,
                  certificate.batch,
                  certificate.template.locale,
                  certificate.batch.program,
                )}
              </CardTitle>
              <CardDescription>
                <Markdown>
                  {replaceVariables(
                    social.ogDescription || defaultOgDescription,
                    certificate,
                    certificate.batch,
                    certificate.template.locale,
                    certificate.batch.program,
                  )}
                </Markdown>
              </CardDescription>
            </CardHeader>
            {hasImage && (
              <CardContent>
                {user.photo ? (
                  <img
                    src={`/cert/${certificate.uuid}/social-preview.png?t=${certificate.updatedAt}`}
                    className="w-full max-w-[600px] aspect-[1.91/1]"
                    alt="Social media preview for shared certificates"
                  />
                ) : (
                  <div className="grid grid-cols-1 grid-rows-1 w-full max-w-[600px]">
                    <img
                      src={`/cert/${certificate.uuid}/social-preview.png?t=${certificate.updatedAt}`}
                      className="w-full aspect-[1.91/1] col-start-1 row-start-1"
                      alt="Social media preview for shared certificates"
                    />
                    <Link
                      to="/user/photo"
                      className="col-start-1 row-start-1 opacity-0 hover:opacity-100"
                      state={{ fromPath: pathname }}
                    >
                      <img
                        src={`/cert/${certificate.uuid}/social-preview.png?t=${certificate.updatedAt}&withPlaceholder=1`}
                        className="w-full aspect-[1.91/1]"
                        alt="Social media preview for shared certificates with a placeholder where you could appear"
                      />
                    </Link>
                  </div>
                )}
              </CardContent>
            )}
          </Card>
          <br />
          <Label>Website of your certificate</Label>
          <Input
            defaultValue={certificateUrl}
            className="max-w-[650px]"
            readOnly
          />

          <div className="flex flex-col sm:flex-row gap-2 max-w-[650px] mb-8">
            <Button onClick={handleCopy} className="sm:w-40 sm:justify-start">
              {copiedToClipboard ? (
                <>
                  <ClipboardCheck />
                  Done
                </>
              ) : (
                <>
                  <ClipboardCopy />
                  Copy URL
                </>
              )}
            </Button>
            <Button asChild>
              <a
                href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(
                  certificateUrl,
                )}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Post on LinkedIn
              </a>
            </Button>
            <Button asChild>
              <a
                href={linkedInAddUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Add to LinkedIn profile
              </a>
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}

export function ErrorBoundary() {
  return (
    <ErrorPublic
      customErrors={{
        404: {
          title: "No certificate found",
          message: "There is no certificate with the provided ID here.",
          detail: "If there should be a certificate here, contact us.",
        },
      }}
    />
  );
}
