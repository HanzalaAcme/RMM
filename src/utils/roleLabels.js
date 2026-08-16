export const STAFF_ROLE_HIERARCHY = [
  "Admin",
  "Divisional Manager",
  "Sales - Business Development Manager",
  "Recruiter"
];

const roleLabelMap = {
  Admin: "Admin",
  "DM (Divisional Manager)": "Divisional Manager",
  "TA Lead": "Divisional Manager",
  "Hiring Manager": "Divisional Manager",
  HM: "Divisional Manager",
  "Dept Head": "Divisional Manager",
  Leadership: "Divisional Manager",
  Finance: "Sales - Business Development Manager",
  "Finance Review": "Sales - Business Development Manager",
  Sales: "Sales - Business Development Manager",
  HR: "Recruiter",
  "HR Admin": "Recruiter",
  Interviewer: "Recruiter",
  Recruitors: "Recruiter",
  Recruiters: "Recruiter"
};

export function displayRoleLabel(value) {
  return roleLabelMap[value] || value || "Recruiter";
}
