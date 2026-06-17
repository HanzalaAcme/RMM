export function maskAuditValue(value) {
  if (!value || typeof value !== "object") return value;
  const clone = { ...value };
  for (const key of ["email", "email_normalized", "phone", "phone_normalized", "current_ctc", "expected_ctc"]) {
    if (key in clone) clone[key] = "[redacted]";
  }
  return clone;
}
