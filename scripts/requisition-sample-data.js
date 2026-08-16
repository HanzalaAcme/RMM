import { getDb, insert, json, nowIso } from "../server/db.js";

const db = getDb();
const TARGET_OPEN = Number(process.argv[2] || 30);
const TARGET_PENDING = Number(process.argv[3] || 22);
const TAG = "REQ-SAMPLE-2026";
const BASE_DATE = new Date("2026-06-18T09:00:00.000Z");

function one(sql, ...params) {
  return db.prepare(sql).get(...params);
}

function all(sql, ...params) {
  return db.prepare(sql).all(...params);
}

function addDays(days, hour = 9) {
  const date = new Date(BASE_DATE);
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}

function dateOnly(days) {
  return addDays(days).slice(0, 10);
}

function slug(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function ensureUser(email, fullName, roleName, initials) {
  let user = one("SELECT * FROM users WHERE LOWER(email) = ?", email.toLowerCase());
  if (!user) {
    const id = insert(db, "users", {
      tenant_id: tenant.id,
      full_name: fullName,
      email: email.toLowerCase(),
      external_subject: `sample|${email.toLowerCase()}`,
      status: "active",
      avatar_initials: initials
    });
    user = one("SELECT * FROM users WHERE id = ?", id);
  }

  if (!one("SELECT id FROM tenant_users WHERE tenant_id = ? AND user_id = ?", tenant.id, user.id)) {
    insert(db, "tenant_users", {
      tenant_id: tenant.id,
      user_id: user.id,
      company_id: company.id,
      country_scope: json(["UAE", "Saudi Arabia", "Qatar"]),
      status: "active",
      created_at: nowIso()
    });
  }

  const role = one("SELECT id FROM roles WHERE name = ?", roleName);
  if (role && !one("SELECT user_id FROM user_roles WHERE user_id = ? AND role_id = ?", user.id, role.id)) {
    insert(db, "user_roles", { user_id: user.id, role_id: role.id });
  }

  return user;
}

function ensureDepartment(name, costCenter) {
  let row = one("SELECT * FROM departments WHERE company_id = ? AND name = ?", company.id, name);
  if (!row) {
    const id = insert(db, "departments", {
      company_id: company.id,
      name,
      cost_center: costCenter
    });
    row = one("SELECT * FROM departments WHERE id = ?", id);
  }
  return row;
}

function ensureLocation(city, country) {
  let row = one("SELECT * FROM locations WHERE company_id = ? AND city = ? AND country = ?", company.id, city, country);
  if (!row) {
    const id = insert(db, "locations", {
      company_id: company.id,
      city,
      country,
      timezone: country === "Saudi Arabia" ? "Asia/Riyadh" : country === "Qatar" ? "Asia/Qatar" : "Asia/Dubai",
      supports_arabic: 1
    });
    row = one("SELECT * FROM locations WHERE id = ?", id);
  }
  return row;
}

function ensurePosition(role, index) {
  const existing = one("SELECT * FROM positions WHERE tenant_id = ? AND title = ?", tenant.id, role.title);
  if (existing) return existing;
  const id = insert(db, "positions", {
    tenant_id: tenant.id,
    company_id: company.id,
    department_id: role.department.id,
    location_id: role.location.id,
    title: role.title,
    grade: role.grade,
    band: role.band,
    reports_to_user_id: hiringManagers[index % hiringManagers.length].id,
    budget_min: role.budgetMin,
    budget_max: role.budgetMax,
    currency: role.currency,
    headcount: role.openings,
    status: "Approved",
    created_at: addDays(-42 + index)
  });
  return one("SELECT * FROM positions WHERE id = ?", id);
}

function ensureRequisition(role, index, status, codePrefix) {
  const reqCode = `${codePrefix}-${String(index + 1).padStart(3, "0")}`;
  const existing = one("SELECT id FROM requisitions WHERE tenant_id = ? AND req_code = ?", tenant.id, reqCode);
  if (existing) return existing.id;

  const position = ensurePosition(role, index + (status === "Pending Approval" ? 100 : 0));
  const recruiter = recruiters[index % recruiters.length];
  const hiringManager = hiringManagers[index % hiringManagers.length];
  const createdAt = addDays(-38 + (index % 18), 8);
  const reqId = insert(db, "requisitions", {
    tenant_id: tenant.id,
    position_id: position.id,
    hiring_manager_id: hiringManager.id,
    recruiter_id: recruiter.id,
    req_code: reqCode,
    openings: role.openings,
    filled_openings: 0,
    target_start_date: dateOnly(18 + (index % 28)),
    budget_min: role.budgetMin,
    budget_max: role.budgetMax,
    currency: role.currency,
    employment_type: role.employment,
    work_mode: role.workMode,
    sla_days: role.sla,
    status,
    approval_route: json(["HM", "Finance", "HR"]),
    required_skills_json: json(role.skills),
    nice_to_have_json: json(role.nice),
    jd_summary: role.summary,
    created_at: createdAt,
    updated_at: addDays(-7 + (index % 8), 13)
  });

  ["HM", "Finance", "HR"].forEach((step, stepIndex) => {
    const isPending = status === "Pending Approval" && stepIndex >= ((index % 3) + 1);
    insert(db, "requisition_approvals", {
      requisition_id: reqId,
      step_order: stepIndex + 1,
      approver_role: step,
      approver_user_id: step === "Finance" ? financeUser.id : step === "HM" ? hiringManager.id : recruiter.id,
      status: isPending ? "Pending" : "Approved",
      decision_at: isPending ? null : addDays(-6 + index + stepIndex, 11),
      comments: `${TAG} approval path`
    });
  });

  ["Career Site", "LinkedIn", "Bayt", "Agencies"].forEach((channel, channelIndex) => {
    insert(db, "job_postings", {
      requisition_id: reqId,
      channel,
      locale: "en",
      url: `https://careers.acmeglobalhub.example/${slug(reqCode)}?src=${slug(channel)}`,
      status: status === "Open" ? "Published" : "Draft",
      source_tag: `${TAG}:${slug(reqCode)}:${slug(channel)}`,
      posted_at: status === "Open" ? addDays(-10 + channelIndex, 9) : null
    });
  });

  return reqId;
}

function attachStarterApplications(reqIds) {
  const candidates = all("SELECT * FROM candidates WHERE tenant_id = ? ORDER BY id LIMIT 80", tenant.id);
  if (!candidates.length) return 0;
  let created = 0;
  reqIds.forEach((reqId, index) => {
    const req = one("SELECT * FROM requisitions WHERE id = ?", reqId);
    if (!req || req.status !== "Open") return;
    const skills = JSON.parse(req.required_skills_json || "[]");
    const appCount = 1 + (index % 4);
    for (let offset = 0; offset < appCount; offset += 1) {
      const candidate = candidates[(index * 3 + offset) % candidates.length];
      if (one("SELECT id FROM applications WHERE tenant_id = ? AND requisition_id = ? AND candidate_id = ?", tenant.id, reqId, candidate.id)) continue;
      const candidateSkills = JSON.parse(candidate.skills_json || "[]");
      const matched = skills.filter((skill) => candidateSkills.includes(skill));
      const missing = skills.filter((skill) => !candidateSkills.includes(skill));
      const score = Math.max(35, Math.min(98, 55 + matched.length * 9 - missing.length * 3 + ((index + offset) % 16)));
      const stage = ["Applied", "Screen", "HM Review", "Interview"][offset % 4];
      const appId = insert(db, "applications", {
        tenant_id: tenant.id,
        candidate_id: candidate.id,
        requisition_id: reqId,
        stage,
        score,
        status: "Active",
        knockout_flags_json: json([]),
        matched_skills_json: json(matched),
        missing_skills_json: json(missing),
        source: candidate.source || "Talent Pool",
        referred_by_user_id: null,
        submitted_at: addDays(-5 + offset, 10),
        updated_at: addDays(-2 + offset, 14)
      });
      insert(db, "application_events", {
        application_id: appId,
        event_type: "sample.requisition.application.created",
        from_stage: null,
        to_stage: stage,
        actor_user_id: recruiters[index % recruiters.length].id,
        notes: `${TAG} starter application for requisition workbench testing`,
        created_at: addDays(-5 + offset, 10)
      });
      created += 1;
    }
  });
  return created;
}

const tenant = one("SELECT * FROM tenants ORDER BY id LIMIT 1");
if (!tenant) throw new Error("Seed the base tenant before adding requisition sample data.");

const company = one("SELECT * FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1", tenant.id);
if (!company) throw new Error("Seed a company before adding requisition sample data.");

const recruiters = [
  ensureUser("sample.recruiter.alpha@acmeglobalhub.example", "Sample Recruiter Alpha", "Recruiter", "RA"),
  ensureUser("sample.recruiter.beta@acmeglobalhub.example", "Sample Recruiter Beta", "Recruiter", "RB"),
  ensureUser("sample.recruiter.gamma@acmeglobalhub.example", "Sample Recruiter Gamma", "Recruiter", "RG")
];
const hiringManagers = [
  ensureUser("sample.hm.operations@acmeglobalhub.example", "Sample Operations HM", "Hiring Manager", "OH"),
  ensureUser("sample.hm.technology@acmeglobalhub.example", "Sample Technology HM", "Hiring Manager", "TH"),
  ensureUser("sample.hm.finance@acmeglobalhub.example", "Sample Finance HM", "Hiring Manager", "FH")
];
const financeUser = ensureUser("sample.finance.approver@acmeglobalhub.example", "Sample Finance Approver", "Finance", "FA");

const departments = [
  ensureDepartment("Enterprise Sales", "ES-220"),
  ensureDepartment("Technology", "TECH-310"),
  ensureDepartment("People Operations", "PO-150"),
  ensureDepartment("Finance Transformation", "FIN-410"),
  ensureDepartment("Operations", "OPS-510")
];

const locations = [
  ensureLocation("Dubai", "UAE"),
  ensureLocation("Abu Dhabi", "UAE"),
  ensureLocation("Doha", "Qatar"),
  ensureLocation("Riyadh", "Saudi Arabia"),
  ensureLocation("Jeddah", "Saudi Arabia")
];

const templates = [
  ["Enterprise Account Executive", "Enterprise Sales", ["Enterprise sales", "GCC market", "CRM", "Negotiation"], ["Arabic", "SaaS"], "Own strategic client acquisition across the GCC enterprise portfolio."],
  ["Cloud Platform Engineer", "Technology", ["Azure", "Kubernetes", "Terraform", "CI/CD"], ["FinOps", "Python"], "Build and operate cloud platforms for regional delivery teams."],
  ["People Analytics Partner", "People Operations", ["People analytics", "SQL", "Power BI", "HR reporting"], ["Arabic", "Workday"], "Lead workforce dashboards, HR metrics, and decision support."],
  ["ERP Finance Consultant", "Finance Transformation", ["D365 FO", "Finance transformation", "UAT", "Process mapping"], ["Arabic", "Tax"], "Deliver ERP finance transformation for enterprise clients."],
  ["Recruitment Operations Lead", "Operations", ["Recruitment operations", "SLA management", "Vendor governance", "Process design"], ["Power BI", "Automation"], "Improve hiring delivery operations and recruiter productivity."],
  ["Cybersecurity GRC Analyst", "Technology", ["ISO 27001", "Risk assessment", "Policy governance", "Audit"], ["Arabic", "Cloud security"], "Support GRC controls, risk registers, and client security evidence."],
  ["Customer Success Manager", "Enterprise Sales", ["Customer success", "Renewals", "Stakeholder management", "SaaS adoption"], ["Arabic", "Power BI"], "Drive post-sale adoption and executive customer relationships."],
  ["Payroll Implementation Specialist", "People Operations", ["Payroll", "GCC labor law", "Data migration", "UAT"], ["Arabic", "SAP SuccessFactors"], "Implement payroll and HR operations processes across GCC entities."]
];

function buildRole(index, status) {
  const template = templates[index % templates.length];
  const department = departments.find((dept) => dept.name === template[1]) || departments[index % departments.length];
  const location = locations[index % locations.length];
  const grade = index % 5 === 0 ? "G8" : index % 3 === 0 ? "G7" : "G6";
  const budgetBase = 26000 + (index % 12) * 2800;
  return {
    title: `${template[0]} - ${status === "Pending Approval" ? "Approval routed" : "Open demand"} ${String(index + 1).padStart(3, "0")}`,
    department,
    location,
    grade,
    band: grade === "G8" ? "Leadership" : "Professional",
    openings: 1 + (index % 4),
    budgetMin: budgetBase,
    budgetMax: budgetBase + 12000 + (index % 5) * 2500,
    currency: "AED",
    employment: index % 6 === 0 ? "Contract" : "Permanent",
    workMode: ["Hybrid", "On-site", "Remote"][index % 3],
    sla: 25 + (index % 5) * 5,
    skills: template[2],
    nice: template[3],
    summary: template[4]
  };
}

const before = {
  open: one("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ? AND req_code LIKE 'SAMPLE-OPEN-%'", tenant.id)?.count || 0,
  pending: one("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ? AND req_code LIKE 'SAMPLE-APP-%'", tenant.id)?.count || 0
};

const openIds = [];
const pendingIds = [];

db.exec("BEGIN");
try {
  for (let i = 0; i < TARGET_OPEN; i += 1) {
    openIds.push(ensureRequisition(buildRole(i, "Open"), i, "Open", "SAMPLE-OPEN"));
  }
  for (let i = 0; i < TARGET_PENDING; i += 1) {
    pendingIds.push(ensureRequisition(buildRole(i, "Pending Approval"), i, "Pending Approval", "SAMPLE-APP"));
  }
  const applicationCount = attachStarterApplications(openIds);
  db.exec("COMMIT");

  const after = {
    open: one("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ? AND req_code LIKE 'SAMPLE-OPEN-%'", tenant.id)?.count || 0,
    pending: one("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ? AND req_code LIKE 'SAMPLE-APP-%'", tenant.id)?.count || 0,
    total_open_workbench: one("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ? AND status = 'Open'", tenant.id)?.count || 0,
    total_pending_queue: one("SELECT COUNT(*) AS count FROM requisitions WHERE tenant_id = ? AND status = 'Pending Approval'", tenant.id)?.count || 0,
    starter_applications_created: applicationCount
  };
  console.log(JSON.stringify({ seeded: true, tag: TAG, before, after }, null, 2));
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
