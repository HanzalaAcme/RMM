export const RECRUITMENT_SERVICES_UI_FLAG = "VITE_RECRUITMENT_SERVICES_ENABLED";

export function isRecruitmentServicesUiEnabled(env = import.meta.env) {
  const value = (env || {})[RECRUITMENT_SERVICES_UI_FLAG];
  if (value === undefined || value === null || String(value).trim() === "") return true;
  return !["false", "0", "off", "no"].includes(String(value).trim().toLowerCase());
}
