import type { CertificateView, CertificateViewBatch, ProgramView } from "./types";
import type { EmailKey } from "./email-templates";

// Date formats a user can pick per placeholder via `{key:format}`, e.g.
// `{batch.startDate:monthYear}`. Without a format, the placeholder's default
// (see `defaultFormat` in the variable catalog) applies.
export const DATE_FORMATS = {
	short: { label: "Short", options: { year: "numeric", month: "short", day: "numeric" } },
	long: { label: "Long", options: { year: "numeric", month: "long", day: "numeric" } },
	numeric: { label: "Numeric", options: { year: "numeric", month: "numeric", day: "numeric" } },
	monthYear: { label: "Month and year", options: { year: "numeric", month: "long" } },
	dayMonth: { label: "Day and month", options: { month: "long", day: "numeric" } },
	month: { label: "Month only", options: { month: "long" } },
	year: { label: "Year only", options: { year: "numeric" } },
} as const satisfies Record<string, { label: string; options: Intl.DateTimeFormatOptions }>;

export type DateFormat = keyof typeof DATE_FORMATS;

// Dates are always rendered in UTC: batch dates are stored as UTC dates, and
// the output must not depend on the server's time zone.
export function formatDate(date: Date, locale: string, format: DateFormat): string {
	return new Intl.DateTimeFormat(locale, {
		...DATE_FORMATS[format].options,
		timeZone: "UTC",
	}).format(date);
}

// A date placeholder value: formatted when the text is rendered, so that
// `{key:format}` can choose the format per use.
export type DateReplacement = {
	date: Date;
	locale: string;
	defaultFormat: DateFormat;
};
export type Replacements = Record<string, string | DateReplacement>;

// Matches `{key}` and `{key:format}`
const PLACEHOLDER_PATTERN = /\{([\w.]+)(?::(\w+))?\}/g;

function isDateFormat(format: string): format is DateFormat {
	return Object.hasOwn(DATE_FORMATS, format);
}

export function applyReplacements(
	text: string,
	replacements: Replacements,
): string {
	return (text || "").replace(
		PLACEHOLDER_PATTERN,
		(match, key: string, format: string | undefined) => {
			if (!Object.hasOwn(replacements, key)) return match;
			const value = replacements[key];

			if (typeof value === "string") {
				// Only date placeholders take a format; leave anything else as is
				return format === undefined ? value : match;
			}

			// An unknown format falls back to the placeholder's default
			return formatDate(
				value.date,
				value.locale,
				format !== undefined && isDateFormat(format) ? format : value.defaultFormat,
			);
		},
	);
}

// `defaultFormat` marks a date placeholder and the format used when none is given.
// `legacy` placeholders keep working in existing content but are hidden from the
// "Add variable" menu (they're covered by a format on another placeholder).
export type VariableDef = {
	placeholder: string;
	label: string;
	defaultFormat?: DateFormat;
	legacy?: boolean;
	// Draws a separator line above this entry in the menu
	separatorBefore?: boolean;
};
export type VariableGroup = { group: string; variables: VariableDef[] };

// Grouped, labeled catalog of the placeholders prepareCertificateReplacements
// substitutes — the single source of truth for both the certificate layout
// editor's "Add variable" menu and the certificate-related email templates.
export const CERTIFICATE_VARIABLE_GROUPS: VariableGroup[] = [
	{
		group: "Certificate",
		variables: [
			{ placeholder: "certificate.fullName", label: "Full Name" },
			{ placeholder: "certificate.firstName", label: "First Name" },
			{ placeholder: "certificate.lastName", label: "Last Name" },
			{ placeholder: "certificate.teamName", label: "Team Name" },
			{ placeholder: "certificate.fullNameCaps", label: "FULL NAME", separatorBefore: true },
			{ placeholder: "certificate.firstNameCaps", label: "FIRST NAME" },
			{ placeholder: "certificate.lastNameCaps", label: "LAST NAME" },
			{ placeholder: "certificate.teamNameCaps", label: "TEAM NAME" },
			{ placeholder: "certificate.createdDate", label: "Created date", defaultFormat: "short", separatorBefore: true },
			{ placeholder: "certificate.id", label: "Unique ID" },
		],
	},
	{
		group: "Batch",
		variables: [
			{ placeholder: "batch.name", label: "Name" },
			{ placeholder: "batch.startDate", label: "Start date", defaultFormat: "short" },
			{ placeholder: "batch.endDate", label: "End date", defaultFormat: "short" },
			{ placeholder: "batch.signatureDate", label: "Signature date", defaultFormat: "numeric", legacy: true },
			{ placeholder: "batch.signatureDateLong", label: "Signature date (long)", defaultFormat: "long", legacy: true },
		],
	},
	{
		group: "Date",
		variables: [
			{ placeholder: "datetime.currentDate", label: "Current date", defaultFormat: "short" },
			{ placeholder: "datetime.currentMonth", label: "Current month", defaultFormat: "monthYear", legacy: true },
		],
	},
];

// Default format per date placeholder, taken from the variable catalog
const DATE_DEFAULT_FORMATS = new Map(
	CERTIFICATE_VARIABLE_GROUPS.flatMap((group) => group.variables).flatMap((v) =>
		v.defaultFormat ? [[v.placeholder, v.defaultFormat] as const] : [],
	),
);

export function prepareCertificateReplacements(
	certificate: CertificateView,
	batch: CertificateViewBatch,
	locale: string,
): Replacements {
	const dateOf = (key: string, date: Date): DateReplacement => ({
		date,
		locale,
		defaultFormat: DATE_DEFAULT_FORMATS.get(key) ?? "short",
	});

	return {
		"certificate.fullName": `${certificate.firstName || ""} ${certificate.lastName || ""}`,
		"certificate.fullNameCaps": `${certificate.firstName.toUpperCase() || ""} ${
			certificate.lastName?.toUpperCase() || ""
		}`,
		"certificate.firstName": certificate.firstName || "",
		"certificate.firstNameCaps": certificate.firstName.toUpperCase() || "",
		"certificate.lastName": certificate.lastName || "",
		"certificate.lastNameCaps": certificate.lastName?.toUpperCase() || "",
		"certificate.teamName": certificate.teamName || "",
		"certificate.teamNameCaps": certificate.teamName?.toUpperCase() || "",
		"certificate.id": certificate.uuid || "",
		"batch.name": batch.name || "",
		"batch.startDate": dateOf("batch.startDate", batch.startDate),
		"batch.endDate": dateOf("batch.endDate", batch.endDate),
		// The signature date is the batch end date
		"batch.signatureDate": dateOf("batch.signatureDate", batch.endDate),
		"batch.signatureDateLong": dateOf("batch.signatureDateLong", batch.endDate),
		"datetime.currentDate": dateOf("datetime.currentDate", new Date()),
		"datetime.currentMonth": dateOf("datetime.currentMonth", new Date()),
		"certificate.createdDate": dateOf("certificate.createdDate", certificate.createdAt),
	};
}

// Certificate variables plus the program-level placeholders resolved by
// prepareProgramReplacements — used by the OpenGraph title/description editor.
export const SOCIAL_PREVIEW_VARIABLE_GROUPS: VariableGroup[] = [
	...CERTIFICATE_VARIABLE_GROUPS,
	{
		group: "Program",
		variables: [
			{ placeholder: "program.name", label: "Name" },
			{ placeholder: "program.website", label: "Website" },
		],
	},
];

export function prepareProgramReplacements(
	program: ProgramView,
): Record<string, string> {
	return {
		"program.name": program.name || "",
		"program.website": program.website || "",
	};
}

export function replaceVariables(
	text: string,
	certificate: CertificateView,
	batch: CertificateViewBatch,
	locale: string = "de-DE",
	program?: ProgramView,
) {
	return applyReplacements(text, {
		...prepareCertificateReplacements(certificate, batch, locale),
		...(program ? prepareProgramReplacements(program) : {}),
	});
}

export const EMAIL_KEY_VARIABLE_GROUPS: Record<EmailKey, VariableGroup[]> = {
  "notification": [
    ...CERTIFICATE_VARIABLE_GROUPS,
    {
      group: "Program & Links",
      variables: [
        { placeholder: "program.name", label: "Program name" },
        { placeholder: "cert.url", label: "Certificate link" },
      ],
    },
  ],
  "notification-public": [
    ...CERTIFICATE_VARIABLE_GROUPS,
    {
      group: "Program & Links",
      variables: [
        { placeholder: "program.name", label: "Program name" },
        { placeholder: "cert.url", label: "Certificate link" },
        { placeholder: "cert.loginUrl", label: "Sign in link" },
        { placeholder: "cert.signAction", label: "Sign action (in/up)" },
      ],
    },
  ],
  "verify-email": [
    {
      group: "User",
      variables: [
        { placeholder: "user.firstName", label: "First name" },
        { placeholder: "user.lastName", label: "Last name" },
        { placeholder: "user.fullName", label: "Full name" },
        { placeholder: "verify.url", label: "Verification link" },
      ],
    },
    {
      group: "Organisation",
      variables: [
        { placeholder: "org.name", label: "Organisation name" },
      ],
    },
  ],
  "password-reset": [
    {
      group: "User",
      variables: [
        { placeholder: "user.firstName", label: "First name" },
        { placeholder: "user.lastName", label: "Last name" },
        { placeholder: "user.fullName", label: "Full name" },
        { placeholder: "reset.url", label: "Reset link" },
      ],
    },
    {
      group: "Organisation",
      variables: [
        { placeholder: "org.name", label: "Organisation name" },
      ],
    },
  ],
  "invite": [
    {
      group: "Invite",
      variables: [
        { placeholder: "invite.firstName", label: "First name" },
        { placeholder: "invite.lastName", label: "Last name" },
        { placeholder: "invite.fullName", label: "Full name" },
        { placeholder: "invite.senderName", label: "Sender name" },
        { placeholder: "invite.acceptUrl", label: "Accept link" },
      ],
    },
    {
      group: "Organisation",
      variables: [
        { placeholder: "org.name", label: "Organisation name" },
      ],
    },
  ],
};

// Flags placeholders in the texts that aren't in the given variable groups, or
// that use a format incorrectly. `where` completes the message, e.g. "this email".
export function checkVariables(
  groups: VariableGroup[],
  texts: string[],
  where: string,
): string[] {
  const known = new Map(
    groups.flatMap((g) => g.variables.map((v) => [v.placeholder, v] as const)),
  );
  const problems = new Set<string>();

  for (const text of texts) {
    for (const [placeholder, name, format] of text.matchAll(PLACEHOLDER_PATTERN)) {
      const variable = known.get(name);
      if (!variable) {
        problems.add(`\`${placeholder}\` is not an available variable for ${where}`);
      } else if (format !== undefined && !variable.defaultFormat) {
        problems.add(`\`${placeholder}\` is not a date, so it doesn't take a format`);
      } else if (format !== undefined && !isDateFormat(format)) {
        problems.add(
          `\`${placeholder}\` is not a known date format (use ${Object.keys(DATE_FORMATS).join(", ")})`,
        );
      }
    }
  }

  return [...problems];
}

export function checkUnknownVariables(key: EmailKey, texts: string[]): string[] {
  return checkVariables(EMAIL_KEY_VARIABLE_GROUPS[key], texts, "this email");
}
