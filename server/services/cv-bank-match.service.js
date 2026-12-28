const skillAliases = new Map(Object.entries({
  js: "javascript",
  ts: "typescript",
  "node.js": "nodejs",
  "node js": "nodejs",
  "react.js": "react",
  reactjs: "react",
  "vue.js": "vue",
  vuejs: "vue",
  postgres: "postgresql",
  "amazon web services": "aws",
  "microsoft azure": "azure",
  "rest api": "rest apis",
  "ms excel": "excel",
  "microsoft excel": "excel",
  k8s: "kubernetes"
}));

function skillKey(value) {
  const skill = String(value).normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  return skillAliases.get(skill) || skill;
}

function uniqueSkills(values, excluded = new Set()) {
  const skills = new Map();
  for (const raw of Array.isArray(values) ? values : []) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const key = skillKey(raw);
    if (!excluded.has(key) && !skills.has(key)) skills.set(key, raw.trim());
  }
  return skills;
}

export function cvBankCriteria(required, preferred, description, catalog = []) {
  const mustHave = uniqueSkills(required);
  const niceToHave = uniqueSkills(preferred, new Set(mustHave.keys()));
  if (mustHave.size || niceToHave.size) return { basis: "structured", mustHave, niceToHave };
  const knownSkills = [
    ...catalog, "Java", "JavaScript", "TypeScript", "React", "Angular", "Vue", "C#", "C++",
    "PostgreSQL", "MySQL", "Docker", "Kubernetes", "Terraform", "AWS", "GCP", "Linux", "Git"
  ];
  const text = String(description || "").normalize("NFKC");
  const fromDescription = knownSkills.filter((skill) => {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}\\p{N}_+#])${escaped}(?![\\p{L}\\p{N}_+#])`, "iu").test(text);
  });
  return {
    basis: fromDescription.length ? "description" : "none",
    mustHave: new Map(),
    niceToHave: uniqueSkills(fromDescription)
  };
}

export function cvBankMatch(criteria, candidateSkills, candidateLanguages = []) {
  const evidence = uniqueSkills([
    ...(Array.isArray(candidateSkills) ? candidateSkills : []),
    ...(Array.isArray(candidateLanguages) ? candidateLanguages : [])
  ]);
  const partition = (criteriaSkills) => {
    const matched = [];
    const missing = [];
    for (const [key, label] of criteriaSkills) {
      (evidence.has(key) ? matched : missing).push(label);
    }
    return { matched, missing };
  };
  const required = partition(criteria.mustHave);
  const preferred = partition(criteria.niceToHave);
  const requiredWeight = criteria.niceToHave.size ? 85 : 100;
  const preferredWeight = criteria.mustHave.size ? 15 : 100;
  const requiredPoints = criteria.mustHave.size ? required.matched.length / criteria.mustHave.size * requiredWeight : 0;
  const preferredPoints = criteria.niceToHave.size ? preferred.matched.length / criteria.niceToHave.size * preferredWeight : 0;
  return {
    score: criteria.basis === "none" ? null : Math.round(requiredPoints + preferredPoints),
    required,
    preferred
  };
}
