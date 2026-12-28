export const applicationSources = [
  "Career Site", "LinkedIn", "Naukri", "NaukriGulf", "Bayt", "GulfTalent",
  "Agency", "Referral", "Recruiter upload", "Other"
];

export function trackedApplicationSource(value) {
  return applicationSources.find((source) => source.toLowerCase() === String(value || "").trim().toLowerCase())
    || "Career Site";
}
