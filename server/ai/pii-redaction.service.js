const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/g;

const PROTECTED_KEYS = new Set([
  "full_name",
  "name",
  "email",
  "email_normalized",
  "phone",
  "phone_normalized",
  "date_of_birth",
  "gender",
  "religion",
  "marital_status",
  "photo",
  "national_id",
  "passport",
  "address",
  "location",
  "work_auth",
  "nationality",
  "current_company",
  "current_designation",
  "current_ctc",
  "expected_ctc",
  "resume_text"
]);

function redactString(value) {
  return value.replace(EMAIL_RE, "[redacted-email]").replace(PHONE_RE, "[redacted-phone]");
}

export function redactForAi(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map(redactForAi);
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => {
        const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
        return !PROTECTED_KEYS.has(normalizedKey);
      })
      .map(([key, item]) => [key, redactForAi(item)]));
  }
  return value;
}

export function safeAiSummary(value) {
  return redactString(JSON.stringify(redactForAi(value))).slice(0, 4000);
}
