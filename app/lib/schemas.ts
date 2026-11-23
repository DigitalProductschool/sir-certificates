import { z } from "zod";
import { assessPassword } from "~/components/password-indicator";
import { generateRandomId } from "~/lib/utils";

// Note on email validation: the default RegEx from Zod is relatively strict and doesn't allow for international/UTF-8 characters in email addresses, that's why we're opting for the looser Unicode pattern
// See more here: https://zod.dev/api?id=emails

// To generate types for the schemas, we can use z.infer(typeof schema), for more see: https://www.allthingstypescript.dev/p/using-zod-schemas-as-source-of-truth

export const RegisterSchema = z.object({
	email: z
		.string("Please enter an email address")
		.min(1, { message: "Please enter an email address" })
		.email({
			pattern: z.regexes.unicodeEmail,
			message: "This email looks incomplete",
		})
		.toLowerCase(),
	password: z
		.string("Please enter a password")
		.trim()
		.refine((val) => assessPassword(val).enough, {
			error: "Please use a stronger password",
		}),
	firstName: z.string("Please enter your first name (given name)").trim(),
	lastName: z.string("Please enter your last name (family name)").trim(),
});

export type RegisterSchemaType = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
	email: z
		.string("Please enter an email address")
		.min(1, { message: "Please enter an email address" })
		.email({
			pattern: z.regexes.unicodeEmail,
			message: "This email looks incomplete",
		})
		.toLowerCase(),
	password: z.string("Please enter a password").trim(),
});

export const EmailSchema = z.object({
	email: z
		.string("Please enter an email address")
		.min(1, { message: "Please enter an email address" })
		.email({
			pattern: z.regexes.unicodeEmail,
			message: "This email looks incomplete",
		})
		.toLowerCase(),
});

export const PasswordSchema = z.object({
	password: z
		.string("Please enter a password")
		.trim()
		.refine((val) => assessPassword(val).enough, {
			error: "Please use a stronger password",
		}),
});

export const CertificateInputSchema = z.object({
	firstName: z
		.string("Please provide at least a first name")
		.min(1, { message: "Please provide at least a first name" }),
	lastName: z.string().optional().nullable(),
	email: z
		.string("Please enter an email address")
		.min(1, { message: "Please enter an email address" })
		.email({
			pattern: z.regexes.unicodeEmail,
			message: "This email looks incomplete",
		})
		.toLowerCase(),
	teamName: z.string().optional().nullable(),
	templateId: z.int("Please select a template"),
});

export const emailTemplateFieldsSchema = z.object({
	subject: z.string().trim().min(1, "Subject is required"),
	htmlBody: z.string().trim().min(1, "HTML body is required"),
	textBody: z.string().trim().min(1, "Plain text body is required"),
});

// Layout of a template (text blocks and QR code), for the template editors.
// Saved layouts are not always complete (older templates have null for unset
// values, or lack ids and QR code settings), so those are normalised first
// (see parseTemplateLayoutForm) and numbers are only required to be finite.
const ColorSchema = z.tuple([
	z.number().min(0).max(1),
	z.number().min(0).max(1),
	z.number().min(0).max(1),
]);

export const TextBlockSchema = z.object({
	id: z.string().default(() => generateRandomId()),
	x: z.number(),
	y: z.number(),
	size: z.number(),
	maxWidth: z.number().optional(),
	lineHeight: z.number().optional(),
	align: z.enum(["left", "center", "right"]).optional(),
	color: ColorSchema.optional(),
	lines: z.array(
		z.object({
			id: z.string().default(() => generateRandomId()),
			font: z.string(),
			text: z.string(),
		}),
	),
}) satisfies z.ZodType<PrismaJson.TextBlock>;

export const QRCodeSchema = z.object({
	show: z.boolean(),
	x: z.number(),
	y: z.number(),
	width: z.number(),
	color: ColorSchema.default([0, 0, 0]),
	background: ColorSchema.default([1, 1, 1]),
	ec: z.enum(["L", "M", "Q", "H"]).default("M"),
}) satisfies z.ZodType<PrismaJson.QRCode>;

export const TemplateLayoutSchema = z.array(TextBlockSchema);

// null stands for "not set" in older data: removed, so the defaults apply
function withoutNulls(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(withoutNulls);
	if (value && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value)
				.filter(([, v]) => v !== null)
				.map(([k, v]) => [k, withoutNulls(v)]),
		);
	}
	return value;
}

// Parses the JSON strings of a form submission with the layout and QR code.
// The issues are described in error, e.g. "layout.0.size: Invalid input".
export function parseTemplateLayoutForm(inputs: {
	layout?: unknown;
	qrcode?: unknown;
}):
	| { layout: PrismaJson.TextBlock[]; qrcode: PrismaJson.QRCode; error?: never }
	| { layout?: never; qrcode?: never; error: string } {
	let rawLayout: unknown;
	let rawQRCode: unknown;
	try {
		rawLayout = withoutNulls(JSON.parse(String(inputs.layout)));
		rawQRCode = withoutNulls(JSON.parse(String(inputs.qrcode)));
	} catch {
		return { error: "The layout is not valid JSON." };
	}
	const layout = TemplateLayoutSchema.safeParse(rawLayout);
	const qrcode = QRCodeSchema.safeParse(rawQRCode);
	if (layout.success && qrcode.success) {
		return { layout: layout.data, qrcode: qrcode.data };
	}
	const issues = [
		...(layout.success
			? []
			: layout.error.issues.map((i) => `layout.${i.path.join(".")}: ${i.message}`)),
		...(qrcode.success
			? []
			: qrcode.error.issues.map((i) => `qrcode.${i.path.join(".")}: ${i.message}`)),
	];
	console.error("Invalid template layout:", issues);
	return { error: `The layout is not valid (${issues[0]}).` };
}
