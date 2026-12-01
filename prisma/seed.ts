import { randomUUID } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../app/generated/prisma/client";
import bcrypt from "bcryptjs";
import {
  EMAIL_DEFAULTS,
  EMAIL_TEMPLATES,
  type EmailKey,
} from "../app/lib/email-templates";

const seedAssetsDir = resolve(import.meta.dirname, "seed-assets");
const storageDir = resolve(import.meta.dirname, "../storage");

const connectionString = `${process.env.DATABASE_URL}`;
const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function main() {
  // Sample data for Certiffy
  const org = await prisma.organisation.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: "Your Certiffy Organisation",
      imprintUrl: "https://www.certiffy.eu/imprint",
      privacyUrl: "https://www.certiffy.eu/privacy",
      senderEmail: "notifications@certiffy.eu",
      senderName: "Certiffy",
    },
  });
  console.log("Organisation:", org);

  // Sample organisation logo (SVG). The file is stored under the logo's database id.
  const orgLogo = await prisma.organisationLogo.upsert({
    where: { orgId: org.id },
    update: { contentType: "image/svg+xml" },
    create: {
      uuid: randomUUID(),
      contentType: "image/svg+xml",
      org: { connect: { id: org.id } },
    },
  });
  await mkdir(`${storageDir}/logos`, { recursive: true });
  await copyFile(
    `${seedAssetsDir}/org-logo.svg`,
    `${storageDir}/logos/_org.${orgLogo.id}.logo.svg`,
  );
  console.log("Organisation logo seeded");

  // Sample user
  const passwordHash = await bcrypt.hash(
    process.env.SEED_ADMIN_PASSWORD || "defaultPW",
    10,
  );
  const admin = await prisma.user.upsert({
    where: {
      id: 1,
    },
    update: {
      email: process.env.SEED_ADMIN_EMAIL,
      password: passwordHash,
      firstName: process.env.SEED_ADMIN_FIRSTNAME,
      lastName: process.env.SEED_ADMIN_LASTNAME,
      isAdmin: true,
      isSuperAdmin: true,
      isVerified: true,
    },
    create: {
      email: process.env.SEED_ADMIN_EMAIL || "admin@example.com",
      password: passwordHash,
      firstName: process.env.SEED_ADMIN_FIRSTNAME || "Alpha",
      lastName: process.env.SEED_ADMIN_LASTNAME || "Omega",
      verifyCode: randomUUID(),
      isAdmin: true,
      isSuperAdmin: true,
      isVerified: true,
    },
  });
  console.log("Admin:", admin);

  // Sample programs
  const program1 = await prisma.program.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: "Your Certiffy Program",
      about:
        "Add a short and sweet description about your program. You can use Markdown syntax for adding **emphasis**.",
      achievement:
        "Describe the achievement you are certifying in 1-2 sentences.",
      website: "https://certiffy.eu",
    },
  });

  console.log("Programs:", program1);

  // Sample batch
  const batch = await prisma.batch.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: "Batch 1",
      startDate: new Date(),
      endDate: new Date(),
      program: {
        connect: { id: 1 },
      },
    },
  });
  console.log("Batch", batch);

  // Sample typefaces (Montserrat, SIL OFL). The font file is stored under
  // the typeface's database id, so it is copied after the upsert.
  await mkdir(`${storageDir}/typefaces`, { recursive: true });
  const typefaces = [
    { name: "Montserrat", weight: 400, style: "normal", file: "Montserrat-Regular.ttf" },
    { name: "Montserrat ExtraBold", weight: 800, style: "normal", file: "Montserrat-ExtraBold.ttf" },
  ];
  for (const { file, ...data } of typefaces) {
    const typeface = await prisma.typeface.upsert({
      where: { name: data.name },
      update: data,
      create: data,
    });
    await copyFile(
      `${seedAssetsDir}/fonts/${file}`,
      `${storageDir}/typefaces/${typeface.id}.ttf`,
    );
    console.log("Typeface:", typeface.name);
  }

  // Sample certificate template (blank A4 page, so no background PDF)
  const template = await prisma.template.upsert({
    where: { id: 1 },
    update: {},
    create: {
      name: "Sample template",
      locale: "en-US",
      program: { connect: { id: program1.id } },
      layout: [
        {
          id: "title",
          x: 48,
          y: 700,
          size: 30,
          maxWidth: 500,
          align: "center",
          lines: [
            { id: "title-1", font: "Montserrat ExtraBold", text: "Certificate of Achievement" },
          ],
        },
        {
          id: "name",
          x: 48,
          y: 560,
          size: 26,
          maxWidth: 500,
          align: "center",
          lines: [
            { id: "name-1", font: "Montserrat ExtraBold", text: "{certificate.fullName}" },
          ],
        },
        {
          id: "text",
          x: 78,
          y: 500,
          size: 13,
          maxWidth: 440,
          align: "center",
          lines: [
            { id: "text-1", font: "Montserrat", text: "has successfully completed " },
            { id: "text-2", font: "Montserrat ExtraBold", text: "{batch.name}" },
            { id: "text-3", font: "Montserrat", text: " from {batch.startDate} to {batch.endDate}." },
          ],
        },
        {
          id: "date",
          x: 48,
          y: 120,
          size: 11,
          maxWidth: 300,
          align: "left",
          lines: [
            { id: "date-1", font: "Montserrat", text: "Munich, {batch.signatureDateLong}" },
          ],
        },
      ],
      qrcode: {
        show: true,
        x: 460,
        y: 90,
        width: 80,
        color: [0, 0, 0],
        background: [1, 1, 1],
        ec: "M",
      },
    },
  });
  console.log("Template:", template.name);

  // Sample social media preview, with a generated plain background image.
  // The composed certificate/photo previews are created from the social
  // preview page ("Update layout").
  const socialWidth = 1200;
  const socialHeight = 630;
  const social = await prisma.socialPreview.upsert({
    where: { programId: program1.id },
    update: {},
    create: {
      ogTitle: "{certificate.fullName} completed {program.name}",
      ogDescription: "Certified in {batch.name}.",
      contentType: "image/png",
      imageWidth: socialWidth,
      imageHeight: socialHeight,
      layout: {
        photo: { x: 450, y: 100, size: 300 },
        certificate: {
          noPhoto: { x: 350, y: 150, w: 500, h: 480 },
          withPhoto: { x: 350, y: 370, w: 500, h: 260 },
        },
      },
      program: { connect: { id: program1.id } },
    },
  });
  await mkdir(`${storageDir}/social`, { recursive: true });
  await writeFile(
    `${storageDir}/social/${social.id}.background.png`,
    await sharp({
      create: {
        width: socialWidth,
        height: socialHeight,
        channels: 3,
        background: "#1e3a5f",
      },
    })
      .png()
      .toBuffer(),
  );
  console.log("SocialPreview seeded for program", program1.id);

  // Sample certificates (idempotent on batch + email)
  const participants = [
    { firstName: "Ada", lastName: "Lovelace", teamName: "Analytical Engines" },
    { firstName: "Grace", lastName: "Hopper", teamName: "Compilers" },
    { firstName: "Alan", lastName: "Turing", teamName: "Analytical Engines" },
  ];
  for (const p of participants) {
    const email = `${p.firstName.toLowerCase()}@example.com`;
    const certificate = await prisma.certificate.upsert({
      where: { certId: { batchId: batch.id, email } },
      update: {},
      create: {
        uuid: randomUUID(),
        email,
        ...p,
        batch: { connect: { id: batch.id } },
        template: { connect: { id: template.id } },
      },
    });
    console.log("Certificate:", certificate.email);
  }

  // Seed org-level email template defaults (idempotent)
  for (const key of Object.keys(EMAIL_TEMPLATES) as EmailKey[]) {
    const defaults = EMAIL_DEFAULTS[key];
    const existing = await prisma.emailTemplate.findFirst({
      where: { key, programId: null },
    });
    if (existing) {
      await prisma.emailTemplate.update({
        where: { id: existing.id },
        data: defaults,
      });
    } else {
      await prisma.emailTemplate.create({
        data: { key, programId: null, ...defaults },
      });
    }
    console.log(`EmailTemplate seeded: ${key}`);
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
