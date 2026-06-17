import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getDb, insert, json, nowIso } from "../server/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const resumeDir = path.join(rootDir, "data", "trial-resumes");
const simulatorStatePath = path.join(rootDir, "data", "trial-simulator-state.json");
const simulatorStopPath = path.join(rootDir, "data", "trial-simulator.stop");
const TAG = "trial-run-2026-06-02";
const STAGES = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];

const db = getDb();

function one(sql, ...params) {
  return db.prepare(sql).get(...params);
}

function all(sql, ...params) {
  return db.prepare(sql).all(...params).map((row) => ({ ...row }));
}

function todayOffset(days, hour = 9) {
  const date = new Date("2026-06-02T00:00:00.000Z");
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date.toISOString();
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

function loadState() {
  if (!existsSync(simulatorStatePath)) {
    return { tag: TAG, ticks: 0, events: 0, started_at: nowIso(), last_tick_at: null };
  }
  try {
    return JSON.parse(readFileSync(simulatorStatePath, "utf8"));
  } catch {
    return { tag: TAG, ticks: 0, events: 0, started_at: nowIso(), last_tick_at: null };
  }
}

function saveState(state) {
  mkdirSync(path.dirname(simulatorStatePath), { recursive: true });
  writeFileSync(simulatorStatePath, JSON.stringify(state, null, 2));
}

function pick(rows, index = 0) {
  if (!rows.length) return null;
  return rows[index % rows.length];
}

function trialActorId() {
  return one("SELECT id FROM users WHERE external_subject = 'trial|trial.recruiter@acme.example'")?.id
    || one("SELECT id FROM users ORDER BY id LIMIT 1")?.id
    || null;
}

function trialInterviewerId() {
  return one("SELECT id FROM users WHERE external_subject = 'trial|trial.interviewer@acme.example'")?.id
    || trialActorId();
}

function trialFinanceId() {
  return one("SELECT id FROM users WHERE external_subject = 'trial|trial.finance@acme.example'")?.id
    || trialActorId();
}

function ensureBaseTenant() {
  let tenant = one("SELECT * FROM tenants ORDER BY id LIMIT 1");
  if (!tenant) {
    const id = insert(db, "tenants", {
      code: "acme-global",
      name: "ACME Global",
      region: "GCC/MEA",
      retention_months: 24,
      created_at: nowIso()
    });
    tenant = one("SELECT * FROM tenants WHERE id = ?", id);
  }

  let company = one("SELECT * FROM companies WHERE tenant_id = ? ORDER BY id LIMIT 1", tenant.id);
  if (!company) {
    const id = insert(db, "companies", {
      tenant_id: tenant.id,
      name: "ACME Global Trial Holding",
      country: "United Arab Emirates",
      default_currency: "AED"
    });
    company = one("SELECT * FROM companies WHERE id = ?", id);
  }

  const departmentNames = [
    ["Technology", "TRIAL-TECH"],
    ["Finance Transformation", "TRIAL-FIN"],
    ["People Operations", "TRIAL-HR"],
    ["Enterprise Sales", "TRIAL-SALES"],
    ["Operations", "TRIAL-OPS"]
  ];
  const departments = departmentNames.map(([name, cost]) => {
    let dept = one("SELECT * FROM departments WHERE company_id = ? AND name = ?", company.id, name);
    if (!dept) {
      const id = insert(db, "departments", { company_id: company.id, name, cost_center: cost });
      dept = one("SELECT * FROM departments WHERE id = ?", id);
    }
    return dept;
  });

  const locationRows = [
    ["Dubai", "UAE", "Asia/Dubai"],
    ["Abu Dhabi", "UAE", "Asia/Dubai"],
    ["Riyadh", "Saudi Arabia", "Asia/Riyadh"],
    ["Doha", "Qatar", "Asia/Qatar"]
  ];
  const locations = locationRows.map(([city, country, timezone]) => {
    let location = one("SELECT * FROM locations WHERE company_id = ? AND city = ?", company.id, city);
    if (!location) {
      const id = insert(db, "locations", { company_id: company.id, city, country, timezone, supports_arabic: 1 });
      location = one("SELECT * FROM locations WHERE id = ?", id);
    }
    return location;
  });

  const trialUsers = [
    ["Trial Recruiter", "trial.recruiter@acme.example", "TR"],
    ["Trial Hiring Manager", "trial.hm@acme.example", "TH"],
    ["Trial Finance Approver", "trial.finance@acme.example", "TF"],
    ["Trial Interviewer", "trial.interviewer@acme.example", "TI"]
  ].map(([full_name, email, avatar_initials]) => {
    let user = one("SELECT * FROM users WHERE tenant_id = ? AND external_subject = ?", tenant.id, `trial|${email}`);
    if (!user) {
      const id = insert(db, "users", {
        tenant_id: tenant.id,
        full_name,
        email,
        external_subject: `trial|${email}`,
        status: "active",
        avatar_initials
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
    return user;
  });

  return { tenant, company, departments, locations, users: trialUsers };
}

const roleCatalog = [
  {
    title: "Azure Data Engineer",
    department: "Technology",
    skills: ["Azure Data Factory", "Databricks", "SQL", "Data modeling", "Python"],
    nice: ["Power BI", "Delta Lake", "Arabic"],
    budget: [28000, 38000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Build governed HR and finance data pipelines, semantic models, and quality controls."
  },
  {
    title: "D365 FO Functional Consultant",
    department: "Technology",
    skills: ["D365 FO", "Procure-to-pay", "UAT", "Arabic documentation", "Finance operations"],
    nice: ["Qatar localization", "Training delivery"],
    budget: [30000, 43000],
    currency: "QAR",
    mode: "Remote",
    summary: "Configure D365 FO procurement and finance localization for GCC rollout."
  },
  {
    title: "People Analytics Manager",
    department: "People Operations",
    skills: ["People analytics", "SQL", "Power BI", "HR reporting", "Workforce planning"],
    nice: ["Arabic", "GCC HR metrics"],
    budget: [30000, 42000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Lead workforce analytics dashboards and HR decision support."
  },
  {
    title: "Recruitment Operations Lead",
    department: "People Operations",
    skills: ["ATS operations", "SLA management", "Recruitment analytics", "Vendor governance"],
    nice: ["Entra ID", "Microsoft Graph"],
    budget: [26000, 36000],
    currency: "AED",
    mode: "Onsite",
    summary: "Run hiring operations, source quality reporting, and recruiter productivity controls."
  },
  {
    title: "ERP Finance Lead",
    department: "Finance Transformation",
    skills: ["D365 Finance", "IFRS", "GCC tax", "Shared services", "Controls"],
    nice: ["Power BI", "Arabic stakeholder management"],
    budget: [42000, 56000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Lead ERP finance process design, controls, and GCC rollout governance."
  },
  {
    title: "Payroll Implementation Specialist",
    department: "Finance Transformation",
    skills: ["Payroll", "GCC labor law", "ERP payroll", "Data migration"],
    nice: ["Arabic", "WPS"],
    budget: [24000, 34000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Implement payroll controls, data migration, and employee pay-cycle validation."
  },
  {
    title: "Enterprise Sales Director",
    department: "Enterprise Sales",
    skills: ["Enterprise SaaS sales", "KSA public sector", "Forecasting", "Arabic", "Partner channel"],
    nice: ["HR technology", "CRM hygiene"],
    budget: [52000, 68000],
    currency: "SAR",
    mode: "Hybrid",
    summary: "Own strategic enterprise accounts and country revenue expansion."
  },
  {
    title: "Customer Success Manager",
    department: "Enterprise Sales",
    skills: ["Customer success", "Renewals", "Stakeholder management", "SaaS adoption"],
    nice: ["Arabic", "HR domain"],
    budget: [26000, 36000],
    currency: "SAR",
    mode: "Remote",
    summary: "Drive adoption, renewal health, and executive stakeholder engagement."
  },
  {
    title: "Cybersecurity GRC Analyst",
    department: "Technology",
    skills: ["ISO 27001", "Risk assessment", "Vendor security", "Audit evidence"],
    nice: ["SOC 2", "Azure security"],
    budget: [28000, 40000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Manage security controls, risk registers, supplier reviews, and compliance evidence."
  },
  {
    title: "Integration Engineer",
    department: "Technology",
    skills: ["REST APIs", "Service Bus", "Node.js", "SQL", "Webhook security"],
    nice: ["Microsoft Graph", "DocuSign"],
    budget: [29000, 41000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Build reliable adapters for job boards, identity, signatures, and HR handover."
  },
  {
    title: "HR Business Partner",
    department: "People Operations",
    skills: ["Employee relations", "Workforce planning", "GCC labor law", "Change management"],
    nice: ["Arabic", "Analytics"],
    budget: [28000, 39000],
    currency: "AED",
    mode: "Onsite",
    summary: "Partner with leaders on workforce planning, engagement, and policy execution."
  },
  {
    title: "Business Analyst",
    department: "Operations",
    skills: ["Requirements gathering", "Process mapping", "SQL", "UAT", "Stakeholder workshops"],
    nice: ["Arabic", "ERP"],
    budget: [22000, 32000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Translate operational needs into process maps, user stories, and acceptance criteria."
  },
  {
    title: "Product Designer",
    department: "Technology",
    skills: ["Enterprise UX", "Figma", "Design systems", "User research", "Accessibility"],
    nice: ["Arabic RTL", "HR SaaS"],
    budget: [26000, 38000],
    currency: "AED",
    mode: "Remote",
    summary: "Design polished enterprise SaaS workflows for recruiter and applicant experiences."
  },
  {
    title: "Talent Acquisition Specialist",
    department: "People Operations",
    skills: ["Sourcing", "Screening", "Interview coordination", "ATS hygiene", "Offer follow-up"],
    nice: ["LinkedIn Recruiter", "Arabic"],
    budget: [18000, 28000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Manage sourcing, screening, and candidate communication for high-volume roles."
  },
  {
    title: "Operations Project Manager",
    department: "Operations",
    skills: ["Project planning", "SLA tracking", "Risk management", "Executive reporting"],
    nice: ["PMP", "Power BI"],
    budget: [33000, 46000],
    currency: "AED",
    mode: "Hybrid",
    summary: "Lead cross-functional operational projects, governance meetings, and delivery reporting."
  }
];

const firstNames = [
  "Aisha", "Omar", "Mariam", "Khalid", "Sara", "Rahul", "Fatima", "Yusuf", "Nadia", "Bilal",
  "Priya", "Ahmed", "Leila", "Hassan", "Noor", "Rania", "Zaid", "Farah", "Tariq", "Maya"
];
const lastNames = [
  "Hassan", "Siddiqui", "Al Fahim", "Khan", "Menon", "Mansour", "Al Karim", "Nair", "Qureshi", "Haddad",
  "Thomas", "Rahman", "Iyer", "Al Nuaimi", "Malik", "Farooq", "Fernandes", "Sheikh", "Das", "Al Qasimi"
];
const sources = ["Portal", "SharePoint", "LinkedIn", "Bayt", "Agency", "Referral"];
const locations = ["Dubai, UAE", "Abu Dhabi, UAE", "Riyadh, Saudi Arabia", "Doha, Qatar", "Sharjah, UAE"];
const nationalities = ["UAE", "India", "Pakistan", "Egypt", "Jordan", "Saudi Arabia", "Philippines", "Lebanon", "Qatar", "United Kingdom"];

function candidateSkills(index, role) {
  const adjacent = [
    "Power BI", "SQL", "Stakeholder management", "Arabic", "Microsoft Graph", "Excel", "Change management",
    "Azure", "Data migration", "Vendor governance", "Process mapping", "Executive reporting"
  ];
  const requiredCount = 2 + (index % Math.min(4, role.skills.length));
  const skills = [...role.skills.slice(0, requiredCount)];
  for (let i = 0; skills.length < 7; i += 1) {
    skills.push(adjacent[(index + i) % adjacent.length]);
  }
  return [...new Set(skills)];
}

function scoreFor(skills, role, index) {
  const overlap = role.skills.filter((skill) => skills.map((s) => s.toLowerCase()).includes(skill.toLowerCase())).length;
  return Math.max(38, Math.min(97, Math.round(45 + (overlap / role.skills.length) * 42 + (index % 11))));
}

function writeResume(candidate, role, skills, index) {
  mkdirSync(resumeDir, { recursive: true });
  const fileName = `${slug(candidate.full_name)}-${String(index).padStart(3, "0")}.pdf`;
  const filePath = path.join(resumeDir, fileName);
  const content = [
    "%PDF-1.4",
    `Trial resume for ${candidate.full_name}`,
    `Target role: ${role.title}`,
    `Location: ${candidate.location}`,
    `Summary: ${candidate.full_name} has ${5 + (index % 12)} years of experience across ${role.department.toLowerCase()} and enterprise transformation projects.`,
    `Skills: ${skills.join(", ")}`,
    `Education: Bachelor degree, professional certification ${index % 3 === 0 ? "included" : "in progress"}.`,
    `Employment history: ACME trial company, GCC enterprise program, implementation and operations delivery.`,
    "%%EOF"
  ].join("\n");
  writeFileSync(filePath, content, "utf8");
  return { fileName, filePath };
}

function writeParsingResume(candidate, role, skills, index) {
  mkdirSync(resumeDir, { recursive: true });
  const fileName = `${slug(candidate.full_name)}-parse-test-${String(index).padStart(2, "0")}.pdf`;
  const filePath = path.join(resumeDir, fileName);
  const content = [
    "%PDF-1.4",
    `Resume parsing test document for ${candidate.full_name}`,
    `Applied role: ${role.title}`,
    `Email: ${candidate.email}`,
    `Phone: ${candidate.phone}`,
    `Location: ${candidate.location}`,
    `Professional summary: ${candidate.full_name} is a trial applicant with enterprise hiring, GCC operations, and HRIS program exposure.`,
    `Core skills: ${skills.join(", ")}`,
    `Recent achievements: reduced requisition SLA risk, improved candidate communication cycles, and supported compliant onboarding documentation.`,
    `Experience 1: Senior Specialist, Enterprise Talent Program, 2022-2026.`,
    `Experience 2: Analyst, Regional Workforce Operations, 2018-2022.`,
    `Education: Bachelor degree with recruitment technology and analytics coursework.`,
    `Languages: English, Arabic`,
    "%%EOF"
  ].join("\n");
  writeFileSync(filePath, content, "utf8");
  return { fileName, filePath };
}

function addPendingResumes(count = 12) {
  const actorId = trialActorId();
  const candidates = all(`
    SELECT c.*, a.requisition_id, p.title AS role_title, r.required_skills_json
    FROM candidates c
    JOIN applications a ON a.candidate_id = c.id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    WHERE c.source_ref LIKE ?
    ORDER BY a.updated_at DESC, c.id ASC
    LIMIT ?
  `, `${TAG}%`, count);

  if (!candidates.length) {
    console.log(JSON.stringify({ added: 0, message: "No trial candidates found. Run npm run trial:seed first." }, null, 2));
    return;
  }

  const created = candidates.map((candidate, index) => {
    const skills = JSON.parse(candidate.required_skills_json || "[]").slice(0, 8);
    const resume = writeParsingResume(candidate, {
      title: candidate.role_title,
      department: "Enterprise Recruitment"
    }, skills, index + 1);
    const documentId = insert(db, "candidate_documents", {
      candidate_id: candidate.id,
      category: "Resume",
      blob_id: resume.filePath,
      file_name: resume.fileName,
      status: "Uploaded",
      created_at: nowIso()
    });
    writeOutbox("candidate_document", documentId, "resume.parsing.requested", {
      candidate_id: candidate.id,
      file_name: resume.fileName,
      source: TAG
    });
    if (actorId) {
      insert(db, "audit_logs", {
        tenant_id: candidate.tenant_id,
        actor_user_id: actorId,
        entity: "AIWorkbench",
        entity_id: documentId,
        action: "resume.uploaded_for_parsing",
        before_json: null,
        after_json: json({ status: "Uploaded", file_name: resume.fileName, tag: TAG }),
        ip_address: "127.0.0.1",
        created_at: nowIso()
      });
    }
    return { candidate: candidate.full_name, file_name: resume.fileName, status: "Uploaded" };
  });

  console.log(JSON.stringify({ added: created.length, status: "Uploaded", resumes_dir: resumeDir, resumes: created }, null, 2));
}

function cleanup() {
  writeFileSync(simulatorStopPath, nowIso(), "utf8");
  db.exec("BEGIN");
  try {
    const candidateIds = all("SELECT id FROM candidates WHERE source_ref LIKE ?", `${TAG}%`).map((row) => row.id);
    const reqIds = all("SELECT id FROM requisitions WHERE req_code LIKE 'TRIAL-2026-%'").map((row) => row.id);
    const positionIds = all("SELECT id FROM positions WHERE title LIKE 'Trial %'").map((row) => row.id);
    const agencyIds = all("SELECT id FROM agencies WHERE name LIKE 'Trial %'").map((row) => row.id);

    if (reqIds.length) {
      const placeholders = reqIds.map(() => "?").join(",");
      const appIds = all(`SELECT id FROM applications WHERE requisition_id IN (${placeholders})`, ...reqIds).map((row) => row.id);
      if (appIds.length) {
        const appPlaceholders = appIds.map(() => "?").join(",");
        db.prepare(`DELETE FROM scorecards WHERE interview_id IN (SELECT id FROM interviews WHERE application_id IN (${appPlaceholders}))`).run(...appIds);
        db.prepare(`DELETE FROM interview_panelists WHERE interview_id IN (SELECT id FROM interviews WHERE application_id IN (${appPlaceholders}))`).run(...appIds);
        db.prepare(`DELETE FROM interviews WHERE application_id IN (${appPlaceholders})`).run(...appIds);
        db.prepare(`DELETE FROM assessments WHERE application_id IN (${appPlaceholders})`).run(...appIds);
        db.prepare(`DELETE FROM offer_approvals WHERE offer_id IN (SELECT id FROM offers WHERE application_id IN (${appPlaceholders}))`).run(...appIds);
        db.prepare(`DELETE FROM offers WHERE application_id IN (${appPlaceholders})`).run(...appIds);
        db.prepare(`DELETE FROM preboarding_tasks WHERE application_id IN (${appPlaceholders})`).run(...appIds);
        db.prepare(`DELETE FROM application_events WHERE application_id IN (${appPlaceholders})`).run(...appIds);
        db.prepare(`DELETE FROM recommendation_scores WHERE application_id IN (${appPlaceholders})`).run(...appIds);
      }
      db.prepare(`DELETE FROM recommendation_feedback WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM recommendation_runs WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM agency_submissions WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM invoices WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM applications WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM requisition_feature_profiles WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM job_postings WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM requisition_approvals WHERE requisition_id IN (${placeholders})`).run(...reqIds);
      db.prepare(`DELETE FROM requisitions WHERE id IN (${placeholders})`).run(...reqIds);
    }

    if (candidateIds.length) {
      const placeholders = candidateIds.map(() => "?").join(",");
      db.prepare(`DELETE FROM candidate_feature_snapshots WHERE candidate_id IN (${placeholders})`).run(...candidateIds);
      db.prepare(`DELETE FROM talent_pool_members WHERE candidate_id IN (${placeholders})`).run(...candidateIds);
      db.prepare(`DELETE FROM candidate_documents WHERE candidate_id IN (${placeholders})`).run(...candidateIds);
      db.prepare(`DELETE FROM candidate_consents WHERE candidate_id IN (${placeholders})`).run(...candidateIds);
      db.prepare(`DELETE FROM candidate_identities WHERE candidate_id IN (${placeholders})`).run(...candidateIds);
      db.prepare(`DELETE FROM agency_submissions WHERE candidate_id IN (${placeholders})`).run(...candidateIds);
      db.prepare(`DELETE FROM invoices WHERE candidate_id IN (${placeholders})`).run(...candidateIds);
      db.prepare(`DELETE FROM candidates WHERE id IN (${placeholders})`).run(...candidateIds);
    }

    if (agencyIds.length) {
      const placeholders = agencyIds.map(() => "?").join(",");
      db.prepare(`DELETE FROM agencies WHERE id IN (${placeholders})`).run(...agencyIds);
    }
    if (positionIds.length) {
      const placeholders = positionIds.map(() => "?").join(",");
      db.prepare(`DELETE FROM positions WHERE id IN (${placeholders})`).run(...positionIds);
    }
    // Keep the reusable trial staff users in place. They are shared by the
    // seed/simulator flows and may already be referenced by audit/session-like
    // records outside the trial dataset, so deleting them can break reseeds.

    db.prepare("DELETE FROM audit_logs WHERE entity IN ('TrialRun', 'AIWorkbench') OR after_json LIKE ?").run(`%${TAG}%`);
    db.prepare("DELETE FROM outbox_events WHERE dispatch_key LIKE ? OR payload_json LIKE ?").run(`%${TAG}%`, `%${TAG}%`);
    db.prepare("DELETE FROM provider_call_logs WHERE operation LIKE 'trial.%'").run();

    db.exec("COMMIT");
    rmSync(resumeDir, { recursive: true, force: true });
    rmSync(simulatorStatePath, { force: true });
    console.log(JSON.stringify({ cleaned: true, tag: TAG, candidates: candidateIds.length, requisitions: reqIds.length }, null, 2));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function trialApplications() {
  return all(`
    SELECT a.*, c.full_name AS candidate_name, c.id AS candidate_id, c.consent_flag, c.source_ref,
           r.req_code, r.id AS req_id, r.currency, r.budget_min, r.budget_max
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    WHERE c.source_ref LIKE ?
    ORDER BY a.updated_at ASC, a.id ASC
  `, `${TAG}%`);
}

function nextStage(current) {
  const index = STAGES.indexOf(current);
  if (index < 0 || index >= STAGES.length - 1) return current;
  return STAGES[index + 1];
}

function writeOutbox(aggregateType, aggregateId, eventType, payload) {
  const dispatchKey = `${TAG}:${eventType}:${aggregateType}:${aggregateId}:${Date.now()}:${Math.random().toString(16).slice(2)}`;
  insert(db, "outbox_events", {
    aggregate_type: aggregateType,
    aggregate_id: aggregateId,
    event_type: eventType,
    dispatch_key: dispatchKey,
    payload_json: json({ tag: TAG, ...payload }),
    status: "pending",
    attempts: 0,
    available_at: nowIso(),
    last_error: null,
    created_at: nowIso()
  });
}

function createInterviewIfNeeded(app, tick) {
  if (one("SELECT id FROM interviews WHERE application_id = ? LIMIT 1", app.id)) return false;
  const start = new Date(Date.now() + (24 + (tick % 12)) * 60 * 60 * 1000);
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const interviewId = insert(db, "interviews", {
    application_id: app.id,
    type: tick % 2 === 0 ? "Panel Interview" : "Hiring Manager Interview",
    scheduled_start: start.toISOString(),
    scheduled_end: end.toISOString(),
    mode: "Teams",
    location: "Microsoft Teams",
    timezone: "Asia/Dubai",
    outcome: "Scheduled",
    meeting_link: `https://teams.microsoft.example/trial/live/${app.id}`,
    created_at: nowIso()
  });
  const interviewerId = trialInterviewerId();
  if (interviewerId) insert(db, "interview_panelists", { interview_id: interviewId, user_id: interviewerId, role_label: "Panelist" });
  writeOutbox("interview", interviewId, "trial.interview.scheduled", { application_id: app.id, candidate_id: app.candidate_id });
  return true;
}

function createScorecardIfNeeded(app, tick) {
  const interview = one("SELECT * FROM interviews WHERE application_id = ? ORDER BY id DESC LIMIT 1", app.id);
  if (!interview || one("SELECT id FROM scorecards WHERE interview_id = ? LIMIT 1", interview.id)) return false;
  const reviewer = trialInterviewerId();
  insert(db, "scorecards", {
    interview_id: interview.id,
    submitted_by_user_id: reviewer,
    criteria_json: json([
      { label: "Role fit", score: Math.max(3, Math.min(5, Math.round(app.score / 22))) },
      { label: "Communication", score: 3 + (tick % 3) },
      { label: "Delivery evidence", score: Math.max(3, Math.min(5, Math.round((app.score + 8) / 22))) }
    ]),
    overall: Math.max(55, Math.min(96, app.score + (tick % 9) - 3)),
    comments: `${TAG} live simulator feedback for ${app.candidate_name}.`,
    submitted_at: nowIso()
  });
  db.prepare("UPDATE interviews SET outcome = ? WHERE id = ?").run(app.score >= 70 ? "Recommended" : "Needs Review", interview.id);
  return true;
}

function createOfferIfNeeded(app, tick) {
  if (one("SELECT id FROM offers WHERE application_id = ? LIMIT 1", app.id)) return false;
  const amount = Math.min(app.budget_max || 45000, (app.budget_min || 25000) + (tick % 8) * 1200);
  const offerId = insert(db, "offers", {
    application_id: app.id,
    grade: "G6",
    base_amount: amount,
    allowances_json: json({ housing: 3500, transport: 1200 }),
    benefits_json: json(["Medical", "Annual flight", "Learning allowance"]),
    variable_pay: 5000,
    currency: app.currency || "AED",
    variance_percent: Math.round(((amount - (app.budget_min || amount)) / Math.max(1, app.budget_min || amount)) * 100),
    status: "Pending Approval",
    letter_blob_id: `${TAG}/offers/live-${app.id}.pdf`,
    expiry_date: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    created_at: nowIso()
  });
  insert(db, "offer_approvals", {
    offer_id: offerId,
    approver_role: "Finance",
    approver_user_id: trialFinanceId(),
    status: "Pending",
    decision_at: null,
    comments: `${TAG} live simulator offer approval`
  });
  writeOutbox("offer", offerId, "trial.offer.approval.requested", { application_id: app.id, candidate_id: app.candidate_id });
  return true;
}

function createPreboardingIfNeeded(app) {
  if (one("SELECT id FROM preboarding_tasks WHERE application_id = ? LIMIT 1", app.id)) return false;
  insert(db, "preboarding_tasks", {
    candidate_id: app.candidate_id,
    application_id: app.id,
    category: "Documents",
    title: "Collect signed offer and identity documents",
    owner_role: "HR",
    due_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    status: "Pending",
    attachments_json: json([])
  });
  return true;
}

function parseSomeResumes(limit, actorId) {
  const documents = all(`
    SELECT cd.id, cd.candidate_id, cd.status
    FROM candidate_documents cd
    JOIN candidates c ON c.id = cd.candidate_id
    WHERE c.source_ref LIKE ? AND cd.status != 'Parsed'
    ORDER BY cd.created_at ASC
    LIMIT ?
  `, `${TAG}%`, limit);
  documents.forEach((document) => {
    db.prepare("UPDATE candidate_documents SET status = 'Parsed' WHERE id = ?").run(document.id);
    writeOutbox("candidate_document", document.id, "trial.resume.parsed", { candidate_id: document.candidate_id });
    insert(db, "audit_logs", {
      tenant_id: one("SELECT tenant_id FROM candidates WHERE id = ?", document.candidate_id).tenant_id,
      entity: "TrialRun",
      entity_id: document.id,
      action: "resume.parsed",
      actor_user_id: actorId,
      before_json: json({ status: document.status, tag: TAG }),
      after_json: json({ status: "Parsed", tag: TAG }),
      ip_address: "trial-simulator",
      created_at: nowIso()
    });
  });
  return documents.length;
}

function updateOfferApprovals(limit) {
  const offers = all(`
    SELECT o.*, a.stage
    FROM offers o
    JOIN applications a ON a.id = o.application_id
    JOIN candidates c ON c.id = a.candidate_id
    WHERE c.source_ref LIKE ? AND o.status = 'Pending Approval'
    ORDER BY o.created_at ASC
    LIMIT ?
  `, `${TAG}%`, limit);
  offers.forEach((offer) => {
    db.prepare("UPDATE offers SET status = 'Issued' WHERE id = ?").run(offer.id);
    db.prepare("UPDATE offer_approvals SET status = 'Approved', decision_at = ?, comments = ? WHERE offer_id = ?")
      .run(nowIso(), `${TAG} live simulator approved`, offer.id);
    writeOutbox("offer", offer.id, "trial.offer.issued", { application_id: offer.application_id });
  });
  return offers.length;
}

function tickSimulator() {
  const state = loadState();
  const actorId = trialActorId();
  const apps = trialApplications().filter((app) => app.status !== "Hired");
  if (!apps.length) {
    console.log(JSON.stringify({ tag: TAG, tick: state.ticks, message: "No active trial applications. Run npm run trial:seed first." }));
    return;
  }

  const batchSize = 3 + (state.ticks % 4);
  const selected = apps.slice(0, batchSize);
  const changes = [];

  db.exec("BEGIN");
  try {
    selected.forEach((app, index) => {
      const before = app.stage;
      const candidateBlocked = app.consent_flag === 0 && ["Applied", "Screening"].includes(app.stage);
      const after = candidateBlocked ? app.stage : nextStage(app.stage);
      const nextScore = Math.max(35, Math.min(99, app.score + ((state.ticks + index) % 7) - 2));

      if (after !== before) {
        db.prepare("UPDATE applications SET stage = ?, score = ?, status = ?, updated_at = ? WHERE id = ?")
          .run(after, nextScore, after === "Hired" ? "Hired" : "Active", nowIso(), app.id);
        insert(db, "application_events", {
          application_id: app.id,
          event_type: "trial.stage.changed",
          from_stage: before,
          to_stage: after,
          actor_user_id: actorId,
          notes: `${TAG} live simulator moved candidate from ${before} to ${after}.`,
          created_at: nowIso()
        });
        db.prepare("UPDATE candidates SET last_activity_at = ? WHERE id = ?").run(nowIso(), app.candidate_id);
        writeOutbox("application", app.id, "trial.application.stage.changed", { candidate_id: app.candidate_id, from_stage: before, to_stage: after });
        changes.push(`${app.req_code}:${app.candidate_name}:${before}->${after}`);
      } else {
        db.prepare("UPDATE applications SET score = ?, updated_at = ? WHERE id = ?").run(nextScore, nowIso(), app.id);
        changes.push(`${app.req_code}:${app.candidate_name}:${before} score ${nextScore}`);
      }

      const activeStage = after;
      if (["Interview", "Offer", "Pre-boarding", "Hired"].includes(activeStage)) createInterviewIfNeeded({ ...app, stage: activeStage, score: nextScore }, state.ticks + index);
      if (["Offer", "Pre-boarding", "Hired"].includes(activeStage)) createScorecardIfNeeded({ ...app, stage: activeStage, score: nextScore }, state.ticks + index);
      if (["Offer", "Pre-boarding", "Hired"].includes(activeStage)) createOfferIfNeeded({ ...app, stage: activeStage, score: nextScore }, state.ticks + index);
      if (["Pre-boarding", "Hired"].includes(activeStage)) createPreboardingIfNeeded({ ...app, stage: activeStage, score: nextScore });
      if (activeStage === "Hired") {
        db.prepare("UPDATE offers SET status = 'Accepted' WHERE application_id = ?").run(app.id);
      }

      insert(db, "audit_logs", {
        tenant_id: app.tenant_id,
        entity: "TrialRun",
        entity_id: app.id,
        action: "simulator.tick",
        actor_user_id: actorId,
        before_json: json({ tag: TAG, stage: before, score: app.score }),
        after_json: json({ tag: TAG, stage: activeStage, score: nextScore }),
        ip_address: "trial-simulator",
        created_at: nowIso()
      });
    });

    const parsed = parseSomeResumes(2 + (state.ticks % 4), actorId);
    const approvedOffers = updateOfferApprovals(1 + (state.ticks % 2));
    insert(db, "provider_call_logs", {
      tenant_id: one("SELECT id FROM tenants ORDER BY id LIMIT 1").id,
      provider_key: "trial-simulator",
      direction: "internal",
      operation: "trial.tick",
      idempotency_key: `${TAG}-${state.ticks + 1}`,
      status: "completed",
      latency_ms: 0,
      correlation_id: TAG,
      error_code: null,
      created_at: nowIso()
    });

    db.exec("COMMIT");
    const nextState = {
      ...state,
      ticks: state.ticks + 1,
      events: state.events + changes.length + parsed + approvedOffers,
      last_tick_at: nowIso()
    };
    saveState(nextState);
    console.log(JSON.stringify({ tag: TAG, tick: nextState.ticks, changes, parsed_resumes: parsed, approved_offers: approvedOffers }, null, 2));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function simulate(options = {}) {
  const intervalMs = positiveInt(options.intervalMs ?? process.env.TRIAL_SIM_INTERVAL_MS, 15000);
  const maxTicks = positiveInt(options.maxTicks ?? process.env.TRIAL_SIM_MAX_TICKS, 0);
  rmSync(simulatorStopPath, { force: true });
  console.log(JSON.stringify({ simulator: "started", tag: TAG, interval_ms: intervalMs, max_ticks: maxTicks || "unlimited" }, null, 2));
  tickSimulator();
  let ticks = 1;
  setInterval(() => {
    try {
      if (existsSync(simulatorStopPath)) {
        console.log(JSON.stringify({ simulator: "stopped", tag: TAG, ticks }));
        process.exit(0);
      }
      if (maxTicks && ticks >= maxTicks) {
        console.log(JSON.stringify({ simulator: "finished", tag: TAG, ticks }));
        process.exit(0);
      }
      tickSimulator();
      ticks += 1;
    } catch (error) {
      console.error(error);
      process.exitCode = 1;
    }
  }, intervalMs);
}

function stopSimulator() {
  writeFileSync(simulatorStopPath, nowIso(), "utf8");
  console.log(JSON.stringify({ simulator: "stop_requested", tag: TAG, stop_file: simulatorStopPath }, null, 2));
}

function seed(seedCount = 100) {
  cleanup();
  const base = ensureBaseTenant();
  [
    ["recommendations.rules_ranker", 1, { rollout: "trial run", source: TAG }],
    ["recommendations.semantic_match", 1, { rollout: "trial run", provider: "SQL fallback until Azure AI Search is connected", source: TAG }],
    ["ai.resume_parsing", 1, { rollout: "trial run", provider: "local queue plus AI extraction adapter", source: TAG }],
    ["ai.analytics_copilot", 1, { rollout: "trial run", provider: "OpenAI if configured, SQL fallback otherwise", source: TAG }],
    ["ai.communication_assistant", 1, { rollout: "trial run", approved_templates_only: true, source: TAG }],
    ["screening.background_checks", 1, { rollout: "trial run", provider: "adapter simulation", source: TAG }],
    ["assessments.provider", 1, { rollout: "trial run", provider: "trial assessment records", source: TAG }]
  ].forEach(([flag_name, enabled, targeting]) => {
    const existing = one("SELECT id FROM feature_flags WHERE tenant_id = ? AND flag_name = ?", base.tenant.id, flag_name);
    if (existing) {
      db.prepare("UPDATE feature_flags SET enabled = ?, targeting_json = ? WHERE id = ?").run(enabled, json(targeting), existing.id);
    } else {
      insert(db, "feature_flags", {
        tenant_id: base.tenant.id,
        flag_name,
        enabled,
        targeting_json: json(targeting),
        created_at: nowIso()
      });
    }
  });
  const deptByName = Object.fromEntries(base.departments.map((dept) => [dept.name, dept]));
  const recruiter = base.users[0];
  const hiringManager = base.users[1];
  const finance = base.users[2];
  const interviewer = base.users[3];
  const applications = [];

  db.exec("BEGIN");
  try {
    const reqIds = roleCatalog.map((role, index) => {
      const dept = deptByName[role.department] || base.departments[index % base.departments.length];
      const location = base.locations[index % base.locations.length];
      const positionId = insert(db, "positions", {
        tenant_id: base.tenant.id,
        company_id: base.company.id,
        department_id: dept.id,
        location_id: location.id,
        title: `Trial ${role.title}`,
        grade: index % 4 === 0 ? "G8" : index % 3 === 0 ? "G7" : "G6",
        band: index % 4 === 0 ? "Leadership" : "Professional",
        reports_to_user_id: hiringManager.id,
        budget_min: role.budget[0],
        budget_max: role.budget[1],
        currency: role.currency,
        headcount: index % 5 === 0 ? 2 : 1,
        status: "Approved",
        created_at: todayOffset(-25 + index)
      });
      const reqId = insert(db, "requisitions", {
        tenant_id: base.tenant.id,
        position_id: positionId,
        hiring_manager_id: hiringManager.id,
        recruiter_id: recruiter.id,
        req_code: `TRIAL-2026-${String(index + 1).padStart(3, "0")}`,
        openings: index % 5 === 0 ? 2 : 1,
        filled_openings: 0,
        target_start_date: todayOffset(25 + index, 0).slice(0, 10),
        budget_min: role.budget[0],
        budget_max: role.budget[1],
        currency: role.currency,
        employment_type: index % 6 === 0 ? "Contract" : "Permanent",
        work_mode: role.mode,
        sla_days: 25 + (index % 5) * 5,
        status: index % 7 === 0 ? "Pending Approval" : "Open",
        approval_route: json(["HM", "Finance", "HR"]),
        required_skills_json: json(role.skills),
        nice_to_have_json: json(role.nice),
        jd_summary: role.summary,
        created_at: todayOffset(-20 + index),
        updated_at: todayOffset(-10 + index)
      });
      ["HM", "Finance", "HR"].forEach((step, stepIndex) => {
        insert(db, "requisition_approvals", {
          requisition_id: reqId,
          step_order: stepIndex + 1,
          approver_role: step,
          approver_user_id: step === "Finance" ? finance.id : step === "HM" ? hiringManager.id : recruiter.id,
          status: stepIndex === 0 || index % 7 !== 0 ? "Approved" : "Pending",
          decision_at: stepIndex === 0 || index % 7 !== 0 ? todayOffset(-18 + index + stepIndex, 11) : null,
          comments: `${TAG} approval simulation`
        });
      });
      ["Career Site", "Internal Jobs", "LinkedIn", "Bayt", "Agencies"].forEach((channel, channelIndex) => {
        insert(db, "job_postings", {
          requisition_id: reqId,
          channel,
          locale: channel === "Internal Jobs" ? "ar-AE" : "en",
          url: `https://careers.acme.example/trial/${slug(role.title)}?src=${slug(channel)}`,
          status: index % 7 === 0 ? "Draft" : "Published",
          source_tag: `${TAG}:${slug(role.title)}:${slug(channel)}`,
          posted_at: index % 7 === 0 ? null : todayOffset(-16 + index + channelIndex, 8)
        });
      });
      return { reqId, role };
    });

    const agencyId = insert(db, "agencies", {
      tenant_id: base.tenant.id,
      name: "Trial GCC Talent Partners",
      contract_type: "Contingency",
      fee_model: "12% first-year base",
      sla_hours: 72,
      active: 1,
      contacts_json: json([{ name: "Trial Agency Desk", email: "trial.agency@example.com" }])
    });

    for (let i = 0; i < seedCount; i += 1) {
      const roleInfo = reqIds[i % reqIds.length];
      const role = roleInfo.role;
      const full_name = `${firstNames[i % firstNames.length]} ${lastNames[(i * 7) % lastNames.length]} ${String(i + 1).padStart(2, "0")}`;
      const skills = candidateSkills(i, role);
      const source = sources[i % sources.length];
      const location = locations[i % locations.length];
      const score = scoreFor(skills, role, i);
      const stage = STAGES[i % STAGES.length];
      const email = `trial.applicant.${String(i + 1).padStart(3, "0")}@example.com`;
      const phone = `97150${String(7000000 + i).padStart(7, "0")}`;
      const candidate = {
        full_name,
        location,
        email,
        phone
      };
      const resume = writeResume(candidate, role, skills, i + 1);
      const candidateId = insert(db, "candidates", {
        tenant_id: base.tenant.id,
        full_name,
        email_normalized: email,
        phone_normalized: phone,
        nationality: nationalities[i % nationalities.length],
        location,
        work_auth: i % 4 === 0 ? "Visa required" : "GCC work authorized",
        notice_period_days: [0, 15, 30, 45, 60][i % 5],
        current_ctc: 15000 + (i % 20) * 1200,
        expected_ctc: 22000 + (i % 25) * 1300,
        currency: role.currency,
        skills_json: json(skills),
        languages_json: json(i % 3 === 0 ? ["English", "Arabic"] : ["English"]),
        resume_blob_id: resume.filePath,
        consent_flag: i % 13 === 0 ? 0 : 1,
        source,
        source_ref: `${TAG}:${source}:${String(i + 1).padStart(3, "0")}`,
        date_of_birth: `19${75 + (i % 20)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`,
        profile_json: json({
          trial_run: TAG,
          experience_years: 4 + (i % 13),
          education: i % 4 === 0 ? "MBA" : "Bachelor degree",
          certifications: skills.filter((skill) => ["Azure", "D365 FO", "ISO 27001", "Power BI", "PMP"].some((cert) => skill.includes(cert))),
          employment_history: ["Regional enterprise project", "GCC transformation program", "Shared services delivery"],
          resume_file: resume.fileName
        }),
        created_at: todayOffset(-12 + (i % 10), 10),
        last_activity_at: todayOffset(-3 + (i % 7), 12)
      });
      insert(db, "candidate_identities", {
        tenant_id: base.tenant.id,
        candidate_id: candidateId,
        provider: "trial-external-id",
        subject: `trial|${email}`,
        email_normalized: email,
        status: "active",
        otp_hash: null,
        otp_expires_at: null,
        failed_attempts: 0,
        locked_until: null,
        last_login_at: null,
        consent_required: i % 13 === 0 ? 1 : 0,
        created_at: todayOffset(-11 + (i % 10), 10)
      });
      insert(db, "candidate_documents", {
        candidate_id: candidateId,
        category: "Resume",
        blob_id: resume.filePath,
        file_name: resume.fileName,
        status: i % 4 === 0 ? "Uploaded" : "Parsed",
        created_at: todayOffset(-10 + (i % 10), 10)
      });
      insert(db, "candidate_consents", {
        candidate_id: candidateId,
        consent_type: "Recruitment Processing",
        version: "trial-v1",
        status: i % 13 === 0 ? "Pending" : "Granted",
        captured_at: todayOffset(-9 + (i % 9), 10),
        expires_at: todayOffset(365, 10)
      });
      const matched = role.skills.filter((skill) => skills.includes(skill));
      const missing = role.skills.filter((skill) => !skills.includes(skill));
      const appId = insert(db, "applications", {
        tenant_id: base.tenant.id,
        candidate_id: candidateId,
        requisition_id: roleInfo.reqId,
        stage,
        score,
        status: stage === "Hired" ? "Hired" : "Active",
        knockout_flags_json: json(i % 13 === 0 ? ["Consent pending"] : []),
        matched_skills_json: json(matched),
        missing_skills_json: json(missing),
        source,
        referred_by_user_id: source === "Referral" ? recruiter.id : null,
        submitted_at: todayOffset(-8 + (i % 8), 9),
        updated_at: todayOffset(-2 + (i % 6), 14)
      });
      insert(db, "application_events", {
        application_id: appId,
        event_type: "trial.application.created",
        from_stage: null,
        to_stage: stage,
        actor_user_id: recruiter.id,
        notes: `${TAG} generated live workflow applicant`,
        created_at: todayOffset(-8 + (i % 8), 9)
      });
      insert(db, "assessments", {
        application_id: appId,
        provider: "Trial Assessment Provider",
        provider_ref: `${TAG}-assessment-${i + 1}`,
        type: "Role Fit",
        score: Math.max(45, Math.min(98, score + ((i % 9) - 4))),
        status: i % 6 === 0 ? "Pending" : "Completed",
        completed_at: i % 6 === 0 ? null : todayOffset(-4 + (i % 5), 13)
      });
      if (stage === "Interview" || stage === "Offer" || stage === "Pre-boarding" || stage === "Hired") {
        const start = todayOffset(2 + (i % 10), 10 + (i % 4));
        const endDate = new Date(start);
        endDate.setUTCHours(endDate.getUTCHours() + 1);
        const interviewId = insert(db, "interviews", {
          application_id: appId,
          type: i % 2 === 0 ? "Panel Interview" : "Hiring Manager Interview",
          scheduled_start: start,
          scheduled_end: endDate.toISOString(),
          mode: "Teams",
          location: "Microsoft Teams",
          timezone: "Asia/Dubai",
          outcome: stage === "Interview" ? "Scheduled" : "Recommended",
          meeting_link: `https://teams.microsoft.example/trial/${appId}`,
          created_at: todayOffset(-2 + (i % 4), 12)
        });
        insert(db, "interview_panelists", { interview_id: interviewId, user_id: interviewer.id, role_label: "Panelist" });
      }
      if (stage === "Offer" || stage === "Pre-boarding" || stage === "Hired") {
        const offerId = insert(db, "offers", {
          application_id: appId,
          grade: "G6",
          base_amount: role.budget[0] + (i % 6) * 1000,
          allowances_json: json({ housing: 3500, transport: 1200 }),
          benefits_json: json(["Medical", "Annual flight", "Learning allowance"]),
          variable_pay: 5000,
          currency: role.currency,
          variance_percent: (i % 9) - 2,
          status: stage === "Offer" ? "Pending Approval" : stage === "Hired" ? "Accepted" : "Issued",
          letter_blob_id: `${TAG}/offers/${appId}.pdf`,
          expiry_date: todayOffset(10 + (i % 7), 0).slice(0, 10),
          created_at: todayOffset(-1 + (i % 4), 12)
        });
        insert(db, "offer_approvals", {
          offer_id: offerId,
          approver_role: "Finance",
          approver_user_id: finance.id,
          status: stage === "Offer" ? "Pending" : "Approved",
          decision_at: stage === "Offer" ? null : todayOffset(0, 13),
          comments: `${TAG} offer approval`
        });
      }
      if (stage === "Pre-boarding" || stage === "Hired") {
        insert(db, "preboarding_tasks", {
          candidate_id: candidateId,
          application_id: appId,
          category: "Documents",
          title: "Collect signed offer and identity documents",
          owner_role: "HR",
          due_date: todayOffset(7 + (i % 5), 0).slice(0, 10),
          status: stage === "Hired" ? "Done" : "Pending",
          attachments_json: json([])
        });
      }
      if (source === "Agency") {
        insert(db, "agency_submissions", {
          agency_id: agencyId,
          requisition_id: roleInfo.reqId,
          candidate_id: candidateId,
          submitted_at: todayOffset(-7 + (i % 6), 9),
          status: score > 72 ? "Shortlisted" : "Submitted",
          feedback: `${TAG} agency submission`
        });
      }
      applications.push(appId);
    }

    insert(db, "audit_logs", {
      tenant_id: base.tenant.id,
      entity: "TrialRun",
      entity_id: 0,
      action: "seeded",
      actor_user_id: recruiter.id,
      before_json: null,
      after_json: json({ tag: TAG, applicants: seedCount, requisitions: 15 }),
      ip_address: "local-script",
      created_at: nowIso()
    });
    db.exec("COMMIT");
    console.log(JSON.stringify({ seeded: true, tag: TAG, applicants: seedCount, requisitions: 15, applications: applications.length, resumes_dir: resumeDir }, null, 2));
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function status() {
  const state = loadState();
  const result = {
    tag: TAG,
    candidates: one("SELECT COUNT(*) AS count FROM candidates WHERE source_ref LIKE ?", `${TAG}%`)?.count || 0,
    requisitions: one("SELECT COUNT(*) AS count FROM requisitions WHERE req_code LIKE 'TRIAL-2026-%'")?.count || 0,
    applications: one(`
      SELECT COUNT(*) AS count
      FROM applications
      WHERE requisition_id IN (SELECT id FROM requisitions WHERE req_code LIKE 'TRIAL-2026-%')
    `)?.count || 0,
    parsed_resumes: one(`
      SELECT COUNT(*) AS count
      FROM candidate_documents
      WHERE blob_id LIKE '%trial-resumes%' AND status = 'Parsed'
    `)?.count || 0,
    pending_outbox: one("SELECT COUNT(*) AS count FROM outbox_events WHERE payload_json LIKE ?", `%${TAG}%`)?.count || 0,
    simulator: {
      ticks: state.ticks || 0,
      events: state.events || 0,
      last_tick_at: state.last_tick_at || null
    },
    resumes_dir: resumeDir
  };
  console.log(JSON.stringify(result, null, 2));
}

const command = process.argv[2] || "status";
if (command === "seed") seed(positiveInt(process.argv[3] || process.env.TRIAL_SEED_COUNT, 100));
else if (command === "cleanup") cleanup();
else if (command === "resumes") addPendingResumes(Number(process.argv[3] || 12));
else if (command === "simulate") simulate({
  intervalMs: process.argv[3] || process.env.TRIAL_SIM_INTERVAL_MS,
  maxTicks: process.argv[4] || process.env.TRIAL_SIM_MAX_TICKS
});
else if (command === "stop") stopSimulator();
else if (command === "tick") tickSimulator();
else if (command === "status") status();
else {
  console.error("Usage: node scripts/trial-data.js [seed <count>|resumes <count>|cleanup|simulate <intervalMs> <maxTicks>|stop|tick|status]");
  process.exit(1);
}
