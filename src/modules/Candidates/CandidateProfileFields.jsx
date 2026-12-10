const profileTypes = ["Candidate", "Specialist", "Consultant", "Contractor", "Executive", "Intern / Graduate", "Future talent"];

const groups = [
  ["Identity and contact", [
    { key: "full_name", label: "Full name", maxLength: 120, minLength: 2, required: true },
    { key: "profile_type", label: "Profile type", options: profileTypes, defaultValue: "Candidate" },
    { key: "email", label: "Email", type: "email", maxLength: 254 },
    { key: "phone", label: "Phone", type: "tel", maxLength: 40 },
    { key: "location", label: "Location", maxLength: 120, minLength: 2, required: true },
    { key: "nationality", label: "Nationality", maxLength: 80 },
    { key: "work_auth", label: "Work authorization", maxLength: 120, minLength: 2, required: true },
    { key: "linkedin_url", label: "LinkedIn URL", maxLength: 500, inputMode: "url", aliases: ["linkedinUrl", "linkedin"], full: true }
  ]],
  ["Employment and compensation", [
    { key: "current_company", label: "Current company", maxLength: 120, aliases: ["currentCompany", "company", "employer"] },
    { key: "current_designation", label: "Current designation", maxLength: 120, aliases: ["currentDesignation", "designation", "job_title", "title"] },
    { key: "experience_years", label: "Total experience (years)", type: "number", min: 0, max: 60, step: "any", aliases: ["experienceYears", "total_experience", "experience"] },
    { key: "notice_period_days", label: "Notice period (days)", type: "number", min: 0, max: 365, required: true },
    { key: "current_ctc", label: "Current CTC", type: "number", min: 0, max: 2147483647 },
    { key: "expected_ctc", label: "Expected CTC", type: "number", min: 0, max: 2147483647 },
    { key: "currency", label: "Currency", maxLength: 3, pattern: "[A-Za-z]{3}", required: true }
  ]],
  ["Skills and sourcing", [
    { key: "skills", label: "Skills", list: true },
    { key: "languages", label: "Languages", list: true },
    { key: "certifications", label: "Certifications", list: true, full: true },
    { key: "source", label: "Source", maxLength: 80, minLength: 2, required: true },
    { key: "source_ref", label: "Source reference", maxLength: 160 },
    { key: "summary", label: "Profile summary", maxLength: 1200, multiline: true, full: true }
  ]]
];

const fields = groups.flatMap(([, items]) => items);
const storedInProfile = new Set([
  "profile_type", "linkedin_url", "current_company", "current_designation",
  "experience_years", "certifications", "summary"
]);

export function candidateProfileValues(candidate) {
  return Object.fromEntries(fields.map(({ key, list, aliases = [], defaultValue = "" }) => {
    const profile = candidate.profile || {};
    const alias = aliases.map((name) => profile[name] ?? candidate[name]).find((value) => value != null && String(value).trim());
    const value = storedInProfile.has(key)
      ? (Object.hasOwn(profile, key) ? profile[key] : candidate[key] ?? alias ?? defaultValue)
      : candidate[key];
    return [key, list && Array.isArray(value) ? value.join("\n") : String(value ?? "")];
  }));
}

export function candidateProfilePatch(initial, draft) {
  return Object.fromEntries(fields.flatMap(({ key, list, type }) => {
    const value = draft[key].trim();
    if (value === initial[key].trim()) return [];
    if (list) return [[key, [...new Set(value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean))]]];
    if (type === "number") return [[key, value === "" ? null : Number(value)]];
    return [[key, value]];
  }));
}

export default function CandidateProfileFields({ initial, draft, disabled, onChange }) {
  return (
    <div className="candidate-add-body candidate-profile-edit-body">
      {groups.map(([heading, items]) => (
        <fieldset key={heading} className="candidate-profile-edit-section" disabled={disabled}>
          <legend>{heading}</legend>
          <div className="candidate-add-grid">
            {items.map(({ key, label, options, list, multiline, full, ...constraints }) => {
              const value = draft[key];
              const control = { value, onChange: (event) => onChange(key, event.target.value) };
              const validation = value !== initial[key] ? constraints : { ...constraints, required: false };
              return (
                <label key={key} className={full ? "candidate-add-wide" : undefined}>
                  <span>{label}</span>
                  {options ? (
                    <select {...control}>
                      {!options.includes(value) && <option value={value}>{value || "Not set"}</option>}
                      {options.map((option) => <option key={option}>{option}</option>)}
                    </select>
                  ) : multiline || list ? (
                    <textarea {...constraints} {...control} rows={multiline ? 4 : 2}
                      placeholder={list ? "Enter one item per line" : undefined} />
                  ) : <input {...validation} {...control} autoFocus={key === "full_name"} />}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
