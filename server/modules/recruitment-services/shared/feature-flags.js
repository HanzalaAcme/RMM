export const RECRUITMENT_SERVICES_FLAGS = [
  "RECRUITMENT_SERVICES_ENABLED",
  "SERVICES_CLIENT_PORTAL_ENABLED",
  "SERVICES_COMMERCIAL_ENABLED",
  "SERVICES_REQUIREMENT_INTELLIGENCE_ENABLED",
  "SERVICES_SOURCING_ENABLED",
  "SERVICES_ENGAGEMENT_ENABLED",
  "SERVICES_AI_SCREENING_ENABLED",
  "SERVICES_FINANCE_ENABLED",
  "SERVICES_COLLECTIONS_ENABLED"
];

export function envFlag(env, name) {
  const value = env[name];
  if (value === undefined || value === null || String(value).trim() === "") {
    return String(env.NODE_ENV || "development").trim().toLowerCase() !== "production";
  }
  return ["true", "1", "yes", "on"].includes(String(value).trim().toLowerCase());
}

export function recruitmentServicesFlagSnapshot(env = process.env) {
  return Object.fromEntries(RECRUITMENT_SERVICES_FLAGS.map((flag) => [flag, envFlag(env, flag)]));
}

export function recruitmentServicesEnabled(env = process.env) {
  return envFlag(env, "RECRUITMENT_SERVICES_ENABLED");
}
