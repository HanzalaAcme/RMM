const STAFF_PII_ROLES = new Set(["Admin", "TA Lead", "Recruiter", "Finance"]);
const COMPENSATION_ROLES = new Set(["Admin", "TA Lead", "Recruiter", "Finance"]);

export function maskEmail(email) {
  if (!email) return null;
  const [name = "", domain = ""] = String(email).split("@");
  return `${name.slice(0, 2)}***@${domain}`;
}

export function maskPhone(phone) {
  if (!phone) return null;
  const value = String(phone);
  return `${value.slice(0, 3)}****${value.slice(-2)}`;
}

export function canSeeCandidatePii(role, { owner = false } = {}) {
  return owner || STAFF_PII_ROLES.has(role);
}

export function canSeeCompensation(role, { owner = false } = {}) {
  return owner || COMPENSATION_ROLES.has(role);
}

export function maskCandidateRecord(candidate, role, options = {}) {
  const visible = canSeeCandidatePii(role, options);
  const compensationVisible = canSeeCompensation(role, options);
  return {
    ...candidate,
    email: visible ? candidate.email : maskEmail(candidate.email),
    email_normalized: visible ? candidate.email_normalized : maskEmail(candidate.email_normalized),
    phone: visible ? candidate.phone : maskPhone(candidate.phone),
    phone_normalized: visible ? candidate.phone_normalized : maskPhone(candidate.phone_normalized),
    resume_blob_id: visible ? candidate.resume_blob_id : null,
    current_ctc: compensationVisible ? candidate.current_ctc : null,
    expected_ctc: compensationVisible ? candidate.expected_ctc : null
  };
}

export function maskOfferRecord(offer, role) {
  const compensationVisible = canSeeCompensation(role);
  const piiVisible = canSeeCandidatePii(role);
  return {
    ...offer,
    candidate_email: piiVisible ? offer.candidate_email : maskEmail(offer.candidate_email),
    candidate_phone: piiVisible ? offer.candidate_phone : maskPhone(offer.candidate_phone),
    base_amount: compensationVisible ? offer.base_amount : null,
    allowances: compensationVisible ? offer.allowances : {},
    allowances_json: compensationVisible ? offer.allowances_json : "{}",
    benefits: compensationVisible ? offer.benefits : {},
    benefits_json: compensationVisible ? offer.benefits_json : "{}",
    variable_pay: compensationVisible ? offer.variable_pay : null,
    variance_percent: compensationVisible ? offer.variance_percent : null,
    letter_blob_id: piiVisible ? offer.letter_blob_id : null
  };
}

export function maskAuditPayload(value) {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(maskAuditPayload);
  const clone = {};
  for (const [key, nested] of Object.entries(value)) {
    const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
    if (/(password|(^|_)token($|_)|secret|(^|_)salt($|_)|api_key|private_key|credentials|credential_hash|storage_path|(^|_)email($|_)|(^|_)phone($|_)|_base64$)/.test(normalizedKey)
      || ["email", "email_normalized", "candidate_email", "signer_email", "actor_email", "phone", "phone_normalized", "candidate_phone", "signer_phone", "current_ctc", "expected_ctc", "base_amount", "allowances", "benefits", "resume_blob_id", "letter_blob_id"].includes(normalizedKey)) {
      clone[key] = "[redacted]";
    } else if (typeof nested === "string" && normalizedKey.endsWith("_json")) {
      try {
        clone[key] = maskAuditPayload(JSON.parse(nested));
      } catch {
        clone[key] = "[structured value omitted]";
      }
    } else if (nested && typeof nested === "object") {
      clone[key] = maskAuditPayload(nested);
    } else {
      clone[key] = nested;
    }
  }
  return clone;
}
