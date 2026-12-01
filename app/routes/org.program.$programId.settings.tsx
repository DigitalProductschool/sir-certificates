import type { Route } from "./+types/org.program.$programId.settings";
import { type ChangeEvent, useRef, useState } from "react";
import { Form, Link, useFetcher, useRouteLoaderData } from "react-router";

import { ArrowUpRight, ImageUp, Trash2Icon } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { Textarea } from "~/components/ui/textarea";
import { FormUpdate } from "~/components/form-update";
import { VariableMenu } from "~/components/variable-menu";
import { VariableWarnings } from "~/components/variable-warnings";

import { useVariableInsertion } from "~/hooks/use-variable-insertion";
import { requireAdminWithProgram } from "~/lib/auth.server";
import { prisma } from "~/lib/prisma.server";
import { CERTIFICATE_VARIABLE_GROUPS } from "~/lib/variables";

export function meta() {
  return [{ title: "Program Settings" }];
}

const allowedUpdateFields = ["name", "achievement", "about", "website"];

// The current date makes no sense for the achievement text, which is the same
// for all certificates of a program
const ACHIEVEMENT_VARIABLE_GROUPS = CERTIFICATE_VARIABLE_GROUPS.filter(
  (group) => group.group !== "Date",
);

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdminWithProgram(request, Number(params.programId));

  const firstTemplate = await prisma.template.findFirst({
    where: {
      programId: Number(params.programId),
    },
    orderBy: {
      name: "asc",
    },
    select: {
      id: true,
    },
  });

  return { firstTemplate };
}

export async function action({ request, params }: Route.ActionArgs) {
  await requireAdminWithProgram(request, Number(params.programId));

  const formData = await request.formData();
  const inputs = Object.fromEntries(formData) as { [k: string]: string };

  const update: { [key: string]: string | boolean } = {};

  allowedUpdateFields.forEach((field) => {
    if (inputs[field]) {
      update[field] = inputs[field].trim();
    }
  });

  if (inputs.advertise !== undefined) {
    update.advertise = inputs.advertise === "true";
  }

  const program = await prisma.program.update({
    where: {
      id: Number(params.programId),
    },
    data: update,
  });

  return { program };
}

export default function ProgramSettings({ loaderData }: Route.ComponentProps) {
  const { firstTemplate } = loaderData;
  // @todo typesafe use of useRouteLoaderData
  const { program } = useRouteLoaderData("routes/org.program.$programId");
  const fetcherIcon = useFetcher({ key: "program-icon" });
  const fetcherAdvertise = useFetcher({ key: "program-advertise" });
  const advertise = fetcherAdvertise.formData
    ? fetcherAdvertise.formData.get("advertise") === "true"
    : program.advertise;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const {
    fieldRef: achievementFieldRef,
    trackingProps: achievementTrackingProps,
    insertAtCursor: insertAtAchievementCursor,
    restoreFocus: restoreAchievementFocus,
  } = useVariableInsertion<HTMLTextAreaElement>();
  const [achievement, setAchievement] = useState<string>(
    program.achievement ?? "",
  );

  const handleUploadClick = () => {
    fileRef.current?.click();
  };

  const handleFileChanged = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.value) {
      fetcherIcon.submit(event.currentTarget.form, {
        method: "POST",
        encType: "multipart/form-data",
      });
      window.setTimeout(() => {
        event.target.value = "";
      }, 100);
    }
  };

  return (
    <>
      <div className="grid gap-8 py-4 max-w-[625px]">
        <section className="flex flex-col gap-2">
          <Label htmlFor="name">Program Name</Label>
          <FormUpdate>
            <Input id="name" name="name" defaultValue={program.name} required />
          </FormUpdate>
        </section>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between max-w-[500px]">
            <Label htmlFor="achievement">Achievement</Label>
            <VariableMenu
              groups={ACHIEVEMENT_VARIABLE_GROUPS}
              triggerSize="icon-sm"
              onInsert={(placeholder) => {
                const el = achievementFieldRef.current;
                if (el) {
                  insertAtAchievementCursor(el.value, `{${placeholder}}`);
                  el.dispatchEvent(new Event("input", { bubbles: true }));
                }
              }}
              onClose={restoreAchievementFocus}
            />
          </div>
          <p className="text-sm text-muted-foreground max-w-[500px]">
            Describe the key achievements the certificate is representing in a
            few words.
          </p>
          <FormUpdate>
            <Textarea
              id="achievement"
              name="achievement"
              ref={achievementFieldRef}
              className="max-w-[500px]"
              defaultValue={program.achievement}
              onChange={(event) => setAchievement(event.target.value)}
              {...achievementTrackingProps}
            />
          </FormUpdate>
          <VariableWarnings
            groups={CERTIFICATE_VARIABLE_GROUPS}
            texts={[achievement]}
            where="the achievement text"
          />
        </section>

        <section className="flex flex-col gap-2">
          <Label htmlFor="about">About the program</Label>
          <p className="text-sm text-muted-foreground max-w-[500px]">
            Provide a short description of the program.
          </p>

          <FormUpdate>
            <Textarea
              id="about"
              name="about"
              defaultValue={program.about}
              rows={6}
            />
          </FormUpdate>
        </section>

        <section className="flex flex-col gap-2">
          <Label htmlFor="website">Website</Label>
          <p className="text-sm text-muted-foreground max-w-[500px]">
            If the program has a website, add the link here. Consider linking
            directly to the application page.
          </p>

          <FormUpdate>
            <Input
              id="website"
              name="website"
              defaultValue={program.website}
              placeholder="https://"
            />
          </FormUpdate>
        </section>

        <section className="flex flex-col gap-2">
          <Label>Logo</Label>
          <p className="text-sm text-muted-foreground max-w-[500px]">
            Add the visual logo mark of your program. This needs to be scalable
            vector image (SVG) and the logo should be placed in the center of a
            transparent canvas with no additional padding around the edges.
          </p>
          <div className="flex gap-4 mt-2">
            {/* @todo implement a preview -> save workflow for changing the logo */}
            <div className="border rounded-lg aspect-square w-48 bg-white flex justify-center items-center">
              {program.logo ? (
                <img
                  src={`/logo/program/${program.logo.uuid}.svg?t=${program.logo.updatedAt}`}
                  alt=""
                  role="presentation"
                />
              ) : (
                "No Logo"
              )}
            </div>
            <div className="flex flex-col gap-2 items-stretch">
              <fetcherIcon.Form
                method="POST"
                action="logo-upload"
                encType="multipart/form-data"
              >
                <input
                  type="file"
                  accept="image/svg+xml"
                  name="programLogo"
                  ref={fileRef}
                  hidden
                  onChange={handleFileChanged}
                />
                <Button
                  type="button"
                  onClick={handleUploadClick}
                  disabled={fetcherIcon.state !== "idle"}
                  className="w-full"
                >
                  <ImageUp />
                  {program.logo ? "Replace" : "Upload"} logo
                </Button>
              </fetcherIcon.Form>
              {program.logo && (
                <Form
                  action={`logo-delete`}
                  method="POST"
                  className="flex grow"
                >
                  <Button type="submit" variant="outline">
                    <Trash2Icon /> Remove logo
                  </Button>
                </Form>
              )}
            </div>
          </div>
        </section>

        {firstTemplate && (
          <section className="flex flex-col gap-2 items-start">
            <Label>Preview</Label>
        <p className="text-sm text-muted-foreground max-w-[500px]">
          Check how the texts will be shown in the public certificate page.
        </p>

            <Button
              variant="outline"
              asChild
              className="pl-0"
            >
              <Link
                to={`/view/sample/${firstTemplate.id}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Preview certificate page <ArrowUpRight />
              </Link>
            </Button>
          </section>
        )}
      </div>

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-4 max-w-[500px]">
            <div className="flex flex-col gap-1">
              <Label htmlFor="advertise">
                Advertise interally
              </Label>
              <span className="text-xs text-muted-foreground">
                Show this program to participants of other programs.
              </span>
            </div>
            <Switch
              id="advertise"
              checked={advertise}
              onCheckedChange={(checked) =>
                fetcherAdvertise.submit(
                  { advertise: String(checked) },
                  { method: "POST", preventScrollReset: true },
                )
              }
            />
          </div>
        </section>      

      <section className="flex flex-col gap-2 my-16">
        <Label>Danger Zone</Label>
        <p className="text-sm text-muted-foreground max-w-[500px]">
          At the moment, all the certificates and batches inside the program
          have to be deleted first, before the program can be deleted.
        </p>

        <Form action={`../delete`} method="POST" className="flex grow">
          <Button type="submit" variant="destructive">
            <Trash2Icon /> Delete this program
          </Button>
        </Form>
      </section>
    </>
  );
}

// @todo add ErrorBoundary
