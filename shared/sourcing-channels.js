export const applicationSources = [
  "Career Site", "LinkedIn", "Naukri", "NaukriGulf", "Bayt", "GulfTalent",
  "Agency", "Referral", "Recruiter upload", "Other"
];

export const sourcingResumeLimits = { count: 25, fileBytes: 4 * 1024 * 1024 };

export function trackedApplicationSource(value) {
  return applicationSources.find((source) => source.toLowerCase() === String(value || "").trim().toLowerCase())
    || "Career Site";
}
