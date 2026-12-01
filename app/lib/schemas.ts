import { z } from "zod";
import { assessPassword } from "~/components/password-indicator";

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
	// Date (YYYY-MM-DD) from <input type="date">; only editable on the edit route
	createdAt: z.iso.date({ message: "Please enter a valid date" }).optional(),
});

export const emailTemplateFieldsSchema = z.object({
	subject: z.string().trim().min(1, "Subject is required"),
	htmlBody: z.string().trim().min(1, "HTML body is required"),
	textBody: z.string().trim().min(1, "Plain text body is required"),
});
