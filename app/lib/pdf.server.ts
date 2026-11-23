import type { Batch, Certificate, Template } from "~/generated/prisma/client";

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFile, readFile, unlink, copyFile } from "node:fs/promises";
import { PassThrough } from "stream";

import archiver from "archiver";
import { pdf as pdfPreview } from "pdf-to-img";
import { PDFDocument, PDFPage, PDFFont, type Color, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { FileUpload } from "@remix-run/form-data-parser";
import slug from "slug";
import QRCode from "qrcode";

import { ensureFolderExists, readFileIfExists } from "./fs.server";
import { prisma, throwErrorResponse } from "./prisma.server";
import { getSampleBatch, getSampleCertificate } from "./sample-data";
import { prepareCertificateReplacements, replaceVariables } from "./variables";
import { getAvailableTypefaces, readFontFile } from "./typeface.server";

import type { CertificatesWithBatch } from "./types";
import { domain } from "./config.server";
import { generateRandomId } from "./utils";
import { defaultPageSize } from "./page-sizes";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

const certDir = resolve(__dirname, "../../storage/certificates");
const previewDir = resolve(__dirname, "../../storage/previews");
const templateDir = resolve(__dirname, "../../storage/templates");

type PDFTextSegment = {
  text: string;
  font: PDFFont;
  split?: string;
};

type SegmentOptions = {
  x: number;
  y: number;
  maxWidth?: number;
  lineHeight?: number;
  size?: number;
  color?: Color;
  align?: "left" | "center" | "right";
  opticalMargin?: boolean; // default: true for right-aligned, false otherwise
};

async function assembleTypefacesFromLayout(
  pdf: PDFDocument,
  layout: PrismaJson.TextBlock[],
) {
  const typefaces = await getAvailableTypefaces();
  const fontMap = new Map<string, PDFFont>();

  for (const text of layout) {
    for (const line of text.lines) {
      if (!fontMap.has(line.font)) {
        const typeface = typefaces.get(line.font);
        if (typeface) {
          const fontBuffer = await readFontFile(typeface.id);
          if (fontBuffer) {
            const font = await pdf.embedFont(fontBuffer, {
              subset: true,
            });
            fontMap.set(line.font, font);
          }
        } else {
          throw new Response("Missing font: '" + line.font + "'", {
            status: 500,
            statusText: "Missing font: '" + line.font + "'",
          });
        }
      }
    }
  }

  return fontMap;
}

// Loads the uploaded background PDF, or creates a blank page of the template's
// size if no PDF has been uploaded (nothing blank is stored on disk).
export async function loadTemplateBackground(
  template: Pick<
    Template,
    "id" | "pageWidth" | "pageHeight" | "backgroundBytes"
  >,
) {
  if (template.backgroundBytes !== null) {
    const templateBuffer = await readFile(`${templateDir}/${template.id}.pdf`);
    return await PDFDocument.load(templateBuffer);
  }
  const pdf = await PDFDocument.create();
  pdf.addPage([template.pageWidth, template.pageHeight]);
  return pdf;
}

// The uploaded background PDF as stored (blank backgrounds have no file)
export async function readTemplateBackgroundFile(
  template: Pick<Template, "id">,
) {
  return await readFile(`${templateDir}/${template.id}.pdf`);
}

// @todo dry up the code for generateCertificate and generateCertificateTemplate

export async function renderCertificatePDF(
  batch: Batch,
  certificate: CertificatesWithBatch,
  template: Template,
  forceQR = false,
) {
  const pdf = await loadTemplateBackground(template);

  // Load custom fonts
  pdf.registerFontkit(fontkit);
  const fontMap = await assembleTypefacesFromLayout(pdf, template.layout);

  // Get a page reference to apply modifications
  const page = pdf.getPages()[0];

  // Add QR code only if the certificate has been published or user is forcing inclusion,
  // and QR code is configured in template
  if (
    (certificate.publishedAt !== null || forceQR) &&
    template.qrcode &&
    template.qrcode.show === true
  ) {
    drawQRCode(
      page,
      `${domain}/view/${certificate.uuid}`,
      template.qrcode.x,
      template.qrcode.y,
      template.qrcode.width,
      template.qrcode.background,
      template.qrcode.color,
      template.qrcode.ec,
    );
  }

  const texts = template.layout;
  texts.forEach((text: PrismaJson.TextBlock) => {
    const lines = text.lines.map((line: PrismaJson.TextSegment) => {
      const replacements = replaceVariables(
        line.text,
        certificate,
        batch,
        template.locale,
      );
      return { text: replacements, font: fontMap.get(line.font)! };
    });

    drawTextBlock(page, lines, {
      size: text.size,
      lineHeight: text.lineHeight,
      x: text.x,
      y: text.y,
      maxWidth: text.maxWidth,
      color: text.color ? rgb(...text.color) : rgb(0, 0, 0),
      align: text.align,
    });
  });

  return Buffer.from(await pdf.save());
}

export async function generateCertificate(
  batch: Batch,
  certificate: CertificatesWithBatch,
  template: Template,
  skipIfExists = true,
) {
  const pdfFilePath = `${certDir}/${certificate.id}.pdf`;

  const folderCreated = await ensureFolderExists(certDir);
  if (!folderCreated) {
    throw new Error("Could not create certificate storage folder");
  }

  if (skipIfExists) {
    const existingFile = await readFileIfExists(pdfFilePath);
    if (existingFile !== false) {
      return existingFile;
    }
  }

  const pdfBuffer = await renderCertificatePDF(batch, certificate, template);
  await writeFile(pdfFilePath, pdfBuffer);
  return pdfBuffer;
}

export async function generateTemplateSample(template: Template) {
  const pdfFilePath = `${templateDir}/${template.id}.sample.pdf`;

  const folderCreated = await ensureFolderExists(templateDir);
  if (!folderCreated) {
    throw new Error("Could not create certificate storage folder");
  }

  const pdfBuffer = await buildTemplateSample(template);
  await writeFile(pdfFilePath, pdfBuffer);

  return pdfBuffer;
}

// Sample batch and certificate used to fill in the variables of a template
function getTemplateSampleData(template: Pick<Template, "id">) {
  const mockBatch: Batch = {
    ...getSampleBatch(),
    id: 1,
    programId: 1,
    updatedAt: new Date(),
  };

  const mockCertificate: Certificate = {
    ...getSampleCertificate(),
    id: 1,
    batchId: 1,
    templateId: template.id,
    publishedAt: new Date(),
    notifiedAt: null,
    mjResponse: {},
  };

  return { mockBatch, mockCertificate };
}

// Values for the variables in the text blocks of a template, as they are
// drawn in the sample certificate
export function getTemplateSampleReplacements(
  template: Pick<Template, "id" | "locale">,
) {
  const { mockBatch, mockCertificate } = getTemplateSampleData(template);
  return prepareCertificateReplacements(
    mockCertificate,
    mockBatch,
    template.locale,
  );
}

// Sample certificate with texts and QR code. Without the background the
// content is drawn on a blank page of the same size.
async function buildTemplateSample(template: Template, withBackground = true) {
  const pdf = await loadTemplateBackground(
    withBackground ? template : { ...template, backgroundBytes: null },
  );

  // Load custom fonts
  pdf.registerFontkit(fontkit);
  const fontMap = await assembleTypefacesFromLayout(
    pdf,
    template.layout as PrismaJson.TextBlock[],
  );

  // Modify page
  const page = pdf.getPages()[0];

  const { mockBatch, mockCertificate } = getTemplateSampleData(template);

  // Add QR Code
  if (template.qrcode && template.qrcode.show === true) {
    drawQRCode(
      page,
      `${domain}/org/program/${template.programId}/${template.id}`,
      template.qrcode.x,
      template.qrcode.y,
      template.qrcode.width,
      template.qrcode.background,
      template.qrcode.color,
      template.qrcode.ec,
    );
  }

  const texts = template.layout;
  texts.forEach((text: PrismaJson.TextBlock) => {
    const lines = text.lines.map((line: PrismaJson.TextSegment) => {
      const replacements = replaceVariables(
        line.text,
        mockCertificate,
        mockBatch,
        template.locale,
      );

      return {
        text: replacements,
        font: fontMap.get(line.font)!,
      };
    });

    drawTextBlock(page, lines, {
      size: text.size,
      lineHeight: text.lineHeight,
      x: text.x,
      y: text.y,
      maxWidth: text.maxWidth,
      color: text.color ? rgb(...text.color) : rgb(0, 0, 0),
      align: text.align,
    });
  });

  // Wrap up and return as buffer
  return Buffer.from(await pdf.save());
}

export async function generateBlankA4Pdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([defaultPageSize.width, defaultPageSize.height]);
  return Buffer.from(await pdf.save());
}

export function drawTextBlock(
  page: PDFPage,
  segments: Array<PDFTextSegment>,
  options: SegmentOptions = { x: 0, y: 0 },
) {
  const size = options.size ?? 12;
  const color = options.color;
  const maxWidth = options.maxWidth ?? page.getWidth();
  const align = options.align ?? "left";
  const opticalMargin =
    options.opticalMargin ?? (align === "right" ? true : false);

  const measure = (font: PDFFont, t: string) => font.widthOfTextAtSize(t, size);

  type Token = { text: string; font: PDFFont; width: number; isSpace: boolean };
  type VisualLine = { tokens: Token[]; width: number };

  // Split a segment into tokens while preserving internal whitespace
  const segmentToTokens = (segment: PDFTextSegment): Token[] => {
    const parts = segment.text.split(/(\s+)/); // keep whitespace runs as tokens
    const tokens: Token[] = [];
    for (const p of parts) {
      if (p === "") continue;
      const isSpace = /^\s+$/.test(p);
      tokens.push({
        text: p,
        font: segment.font,
        width: measure(segment.font, p),
        isSpace,
      });
    }
    return tokens;
  };

  const lines: VisualLine[] = [];
  let current: Token[] = [];
  let currentWidth = 0;

  const trimTrailingSpaces = () => {
    while (current.length && current[current.length - 1].isSpace) {
      currentWidth -= current[current.length - 1].width;
      current.pop();
    }
  };

  const pushLine = () => {
    trimTrailingSpaces();
    if (!current.length) return;
    lines.push({ tokens: current, width: currentWidth });
    current = [];
    currentWidth = 0;
  };

  // Build visual lines with wrapping (no inter-segment spaces injected)
  for (const seg of segments) {
    const tokens = segmentToTokens(seg);
    for (const tok of tokens) {
      // Skip leading spaces at the start of a new visual line
      if (!current.length && tok.isSpace) continue;

      const candidate = currentWidth + tok.width;

      if (candidate <= maxWidth || !current.length) {
        current.push(tok);
        currentWidth = candidate;

        // If a single non-space token overflows on an empty line, allow it and flush (no hyphenation here)
        if (!tok.isSpace && !current.length && tok.width > maxWidth) {
          pushLine();
        }
      } else {
        // Wrap, then place token on the next line (drop leading spaces)
        pushLine();
        if (!tok.isSpace) {
          current.push(tok);
          currentWidth = tok.width;
          if (tok.width > maxWidth) pushLine();
        }
      }
    }
  }
  pushLine();

  // --- Optical margin alignment (right) ---
  // Map of trailing characters → fraction of their width to "hang" outside the box.
  // Tweak to taste per font. Values are conservative to avoid overhang looking exaggerated.
  const HANG_FACTORS: Record<string, number> = {
    ".": 0.6,
    ",": 0.6,
    ";": 0.5,
    ":": 0.5,
    "!": 0.45,
    "?": 0.45,
    "…": 0.9,
    "'": 0.35,
    "’": 0.35,
    '"': 0.35,
    "”": 0.35,
    ")": 0.25,
    "]": 0.25,
    "»": 0.35,
  };

  const computeRightHang = (line: VisualLine): number => {
    // Find last non-space token
    for (let i = line.tokens.length - 1; i >= 0; i--) {
      const t = line.tokens[i];
      if (t.isSpace || !t.text) continue;

      // Examine trailing code points so sequences like '."' or '…"' hang cumulatively.
      const chars = Array.from(t.text);
      let hang = 0;
      for (let j = chars.length - 1; j >= 0; j--) {
        const ch = chars[j];
        const factor = HANG_FACTORS[ch];
        if (!factor) break; // stop at first non-hangable char
        hang += measure(t.font, ch) * factor;
      }
      return hang;
    }
    return 0;
  };

  // Draw with alignment (+ optional optical margin for right)
  let y = options.y;
  const lineHeight = options.lineHeight ?? size * 1.4;

  for (const line of lines) {
    let x = options.x;
    if (align === "left") {
      x = options.x;
    } else if (align === "center") {
      x = options.x + (maxWidth - line.width) / 2;
    } else if (align === "right") {
      let base = options.x + (maxWidth - line.width);
      if (opticalMargin) {
        base += computeRightHang(line); // shift right so punctuation hangs outside
      }
      x = base;
    }

    for (const t of line.tokens) {
      page.drawText(t.text, { font: t.font, size, color, x, y });
      x += t.width;
    }
    y -= lineHeight;
  }
}

export function drawQRCode(
  page: PDFPage,
  url: string,
  left: number,
  top: number,
  width: number,
  background: [number, number, number],
  color: [number, number, number],
  errorCorrectionLevel: "L" | "M" | "Q" | "H",
) {
  const qrMatrix = QRCode.create(url, { errorCorrectionLevel });
  const modules = qrMatrix.modules;
  const size = modules.size;
  //const moduleSize = 1; // Size of each QR code square in PDF units

  //const qrCodeSize = size * moduleSize;
  const qrCodeSize = width;
  const qrCodeX = left;
  const qrCodeY = top;

  const moduleSize = qrCodeSize / size;

  // Draw white background for QR code
  page.drawRectangle({
    x: qrCodeX - moduleSize,
    y: qrCodeY - moduleSize,
    width: qrCodeSize + moduleSize * 2,
    height: qrCodeSize + moduleSize * 2,
    color: rgb(...background),
  });

  // Draw each module as a rectangle
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules.get(x, y)) {
        page.drawRectangle({
          x: qrCodeX + x * moduleSize,
          y: qrCodeY + (size - 1 - y) * moduleSize, // Flip Y coordinate
          width: moduleSize,
          height: moduleSize,
          color: rgb(...color),
        });
      }
    }
  }
}

export async function generatePreviewOfCertificate(
  certificate: Certificate,
  skipIfExists = true,
) {
  const previewFilePath = `${previewDir}/${certificate.id}.png`;
  const pdfFilePath = `${certDir}/${certificate.id}.pdf`;
  return await generatePdfPreview(pdfFilePath, previewFilePath, skipIfExists);
}

export async function generatePreviewOfTemplate(
  template: Template,
  skipIfExists = true,
) {
  const previewFilePath = `${previewDir}/tpl-${template.id}.png`;
  const pdfFilePath = `${templateDir}/${template.id}.sample.pdf`;
  return await generatePdfPreview(pdfFilePath, previewFilePath, skipIfExists);
}

// Renders the preview without the background layer. Not stored on disk.
export async function generateTemplatePreviewWithoutBackground(
  template: Template,
) {
  const sample = await buildTemplateSample(template, false);
  const document = await pdfPreview(sample, { scale: 2 });
  for await (const page of document) {
    return page;
  }
}

// Renders the complete preview, with the background. Not stored on disk (the
// stored preview is the published version), e.g. for a draft.
export async function generateTemplatePreviewUncached(template: Template) {
  const sample = await buildTemplateSample(template, true);
  const document = await pdfPreview(sample, { scale: 2 });
  for await (const page of document) {
    return page;
  }
}

// Renders only the background layer. Not stored on disk.
export async function generateTemplateBackgroundPreview(template: Template) {
  const pdf = await loadTemplateBackground(template);
  const document = await pdfPreview(Buffer.from(await pdf.save()), {
    scale: 2,
  });
  for await (const page of document) {
    return page;
  }
}

export async function generatePdfPreview(
  pdfFilePath: string,
  previewFilePath: string,
  skipIfExists = true,
) {
  const folderCreated = await ensureFolderExists(previewDir);
  if (!folderCreated) {
    throw new Error("Could not create preview storage folder");
  }

  if (skipIfExists) {
    const existingFile = await readFileIfExists(previewFilePath);
    if (existingFile !== false) {
      return existingFile;
    }
  }

  // @todo make sure that the PDF file exists

  // Generate PDF preview PNG
  const document = await pdfPreview(pdfFilePath, {
    scale: 2,
  });

  for await (const page of document) {
    await writeFile(previewFilePath, page);
    return page;
  }
}

export async function readPreviewOfTemplate(template: Template) {
  const previewFilePath = `${previewDir}/tpl-${template.id}.png`;
  return readFileIfExists(previewFilePath);
}

// Validates an uploaded background PDF in memory (nothing is written to disk)
// and returns its content with the size and byte size in the form stored on
// the template. Throws a 400 response for files that are not valid PDFs.
export async function readBackgroundUpload(fileUpload: FileUpload) {
  const buffer = Buffer.from(await fileUpload.arrayBuffer());
  try {
    const pdf = await PDFDocument.load(buffer);
    const { width, height } = pdf.getPages()[0].getSize();
    return {
      buffer,
      pageWidth: Math.round(width),
      pageHeight: Math.round(height),
      backgroundBytes: buffer.byteLength,
    };
  } catch {
    throw new Response("The uploaded file is not a valid PDF", { status: 400 });
  }
}

export async function saveTemplateBackground(
  templateId: number,
  buffer: Buffer,
) {
  const folderCreated = await ensureFolderExists(templateDir);
  if (!folderCreated) {
    throw new Error("Could not create templates storage folder");
  }

  await writeFile(`${templateDir}/${templateId}.pdf`, buffer);
}

export async function duplicateTemplate(
  existingTpl: Template,
  duplicatedTpl: Template,
) {
  if (existingTpl.backgroundBytes !== null) {
    await copyFile(
      `${templateDir}/${existingTpl.id}.pdf`,
      `${templateDir}/${duplicatedTpl.id}.pdf`,
    );
  }
  await copyFile(
    `${templateDir}/${existingTpl.id}.sample.pdf`,
    `${templateDir}/${duplicatedTpl.id}.sample.pdf`,
  );
  await copyFile(
    `${previewDir}/tpl-${existingTpl.id}.png`,
    `${previewDir}/tpl-${duplicatedTpl.id}.png`,
  );
  return true;
}

export async function deleteCertificatePreview(certificateId: number) {
  return await unlink(`${previewDir}/${certificateId}.png`).catch((error) => {
    console.error(
      `Encountered the following error when trying to delete the certificate preview file in storage for ID ${certificateId}:`,
    );
    console.error(error);
  });
}

export async function deleteCertificatePDF(certificateId: number) {
  return await unlink(`${certDir}/${certificateId}.pdf`).catch((error) => {
    console.error(
      `Encountered the following error when trying to delete the certificate PDF file in storage for ID ${certificateId}:`,
    );
    console.error(error);
  });
}

export async function deleteCertificate(certificateId: number) {
  await deleteCertificatePreview(certificateId);
  await deleteCertificatePDF(certificateId);

  return await prisma.certificate
    .delete({
      where: {
        id: certificateId,
      },
    })
    .catch((error) => {
      console.error(error);
      throwErrorResponse(error, "Could not delete certificate");
    });
}

export const sampleLayout: PrismaJson.TextBlock[] = [
  {
    id: generateRandomId(),
    x: 50,
    y: 550,
    size: 12,
    align: "left",
    color: [0, 0, 0],
    lines: [],
  },
];

export const sampleQR: PrismaJson.QRCode = {
  show: false,
  x: 452,
  y: 752,
  width: 40,
  color: [0, 0, 0],
  background: [1, 1, 1],
  ec: "M",
};

export type CertificateData = { cert: Certificate; buffer?: Buffer };

export async function resolveCertificateData(
  certificates: CertificatesWithBatch[],
  includeQR: boolean,
): Promise<CertificateData[]> {
  if (!includeQR) {
    return certificates.map((cert) => ({ cert }));
  }

  const unpublished = certificates.filter((c) => c.publishedAt === null);
  const templateIds = [...new Set(unpublished.map((c) => c.templateId))];
  const templates = await prisma.template.findMany({
    where: { id: { in: templateIds } },
  });
  const templateMap = new Map(templates.map((t) => [t.id, t]));

  const entries: CertificateData[] = [];
  for (const cert of certificates) {
    if (cert.publishedAt === null) {
      const buffer = await renderCertificatePDF(
        cert.batch,
        cert,
        templateMap.get(cert.templateId)!,
        true,
      );
      entries.push({ cert, buffer });
    } else {
      entries.push({ cert });
    }
  }
  return entries;
}

export async function mergeCertificatesForPrint(entries: CertificateData[]) {
  const mergedPdf = await PDFDocument.create();

  for (const { cert, buffer } of entries) {
    const pdfBytes = buffer ?? (await readFile(`${certDir}/${cert.id}.pdf`));
    const certPdf = await PDFDocument.load(pdfBytes);
    const copiedPages = await mergedPdf.copyPages(
      certPdf,
      certPdf.getPageIndices(),
    );
    copiedPages.forEach((page) => mergedPdf.addPage(page));
  }

  const mergedBytes = Buffer.from(await mergedPdf.save());

  return new Response(mergedBytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="certificates-print.pdf"`,
    },
  });
}

export function downloadCertificates(entries: CertificateData[]) {
  // PassThrough stream for piping the archive directly to the response
  const stream = new PassThrough();
  const archive = archiver("zip", { zlib: { level: 9 } });
  const zipFilename = "certificates.zip";

  archive.on("error", (err: Error) => {
    console.error("Error creating archive:", err);
    stream.emit("error", err);
  });

  archive.pipe(stream);

  entries.forEach(({ cert, buffer }) => {
    const name = cert.teamName
      ? `${slug(cert.teamName)}/${slug(cert.firstName)} ${slug(cert.lastName || "")}.certificate.pdf`
      : `${slug(cert.firstName)} ${slug(cert.lastName || "")}.certificate.pdf`;

    if (buffer) {
      archive.append(buffer, { name });
    } else {
      archive.file(`${certDir}/${cert.id}.pdf`, { name });
    }
  });

  // Finalize the archive (starts streaming to the response)
  archive.finalize();

  return new Response(stream as unknown as BodyInit, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zipFilename}"`,
    },
  });
}
