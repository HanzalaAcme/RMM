import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { getDb, insert, nowIso } from "../server/db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, "..");

const WEB_ORIGIN = process.env.PW_WEB_ORIGIN || "http://127.0.0.1:5173";
const API_ORIGIN = process.env.PW_API_ORIGIN || "http://127.0.0.1:4141";
const API_THROTTLE_MS = Number(process.env.PW_API_THROTTLE_MS || 200);
const UI_STEP_DELAY_MS = Number(process.env.PW_UI_STEP_DELAY_MS || 350);
const RATE_LIMIT_COOLDOWN_MS = Number(process.env.PW_RATE_LIMIT_COOLDOWN_MS || 0);
const AFTER_UI_COOLDOWN_MS = Number(process.env.PW_AFTER_UI_COOLDOWN_MS || 0);
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const evidenceDir = path.join(repoRoot, "test-results", `client-services-e2e-sweep-${stamp}`);
let cachedCsrfToken = null;

const serviceRoutes = [
  { name: "service-overview", route: "/app/recruitment-services", heading: /Recruitment Services|Service Overview|Client Services/i },
  { name: "client-onboarding", route: "/app/client-onboarding", heading: /Enterprise client registration|Client onboarding/i },
  { name: "client-accounts", route: "/app/client-accounts", heading: /Client accounts|Active service accounts/i },
  { name: "client-requirements", route: "/app/client-requirements", heading: /Client requirements|Requirement/i },
  { name: "service-assignments", route: "/app/service-assignments", heading: /Service assignments|Assignment/i },
  { name: "client-submissions", route: "/app/client-submissions", heading: /Client submissions|Submission/i },
  { name: "placement-finance", route: "/app/placement-finance", heading: /Placement finance|Invoice|Placement/i }
];

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function unique(label) {
  return `${label} ${stamp.slice(0, 19)}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function row(db, sql, ...params) {
  return db.prepare(sql).get(...params);
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function authenticate(context, request) {
  const db = getDb();
  const tenant = row(db, "SELECT id FROM tenants ORDER BY id LIMIT 1");
  if (!tenant?.id) throw new Error("No tenant row exists for authenticated QA sweep.");

  const user = row(db, `
    SELECT u.id, u.full_name, u.email
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ? AND r.name = 'Admin'
    ORDER BY u.id
    LIMIT 1
  `, tenant.id) || row(db, "SELECT id, full_name, email FROM users WHERE tenant_id = ? ORDER BY id LIMIT 1", tenant.id);
  if (!user?.id) throw new Error("No staff user exists for authenticated QA sweep.");

  const token = `qa-admin-${crypto.randomUUID()}`;
  insert(db, "user_sessions", {
    tenant_id: tenant.id,
    actor_type: "staff",
    user_id: user.id,
    candidate_id: null,
    session_token_hash: sha256(token),
    device_hash: `qa-device-${token}`,
    ip_hash: `qa-ip-${token}`,
    user_agent_hash: `qa-agent-${token}`,
    status: "active",
    issued_at: nowIso(),
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
    last_seen_at: nowIso()
  });

  await context.clearCookies();
  await context.addCookies([
    { name: "rmm_session", value: token, url: WEB_ORIGIN, httpOnly: true, sameSite: "Lax" },
    { name: "rmm_session", value: token, url: API_ORIGIN, httpOnly: true, sameSite: "Lax" }
  ]);

  const auth = await request.get(`${API_ORIGIN}/api/auth/me`, {
    headers: { cookie: `rmm_session=${encodeURIComponent(token)}`, "cache-control": "no-store" }
  });
  const payload = await auth.json().catch(() => ({}));
  if (!auth.ok() || !payload.authenticated) {
    throw new Error(`Authentication failed during QA setup: ${auth.status()} ${JSON.stringify(payload)}`);
  }
  return { tenantId: tenant.id, user };
}

async function getCsrf(request) {
  if (cachedCsrfToken) return cachedCsrfToken;
  const response = await request.get(`${API_ORIGIN}/api/auth/csrf`, {
    headers: { "cache-control": "no-store" }
  });
  if (API_THROTTLE_MS) await sleep(API_THROTTLE_MS);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok() || !payload.csrfToken) {
    throw new Error(`CSRF fetch failed: ${response.status()} ${JSON.stringify(payload)}`);
  }
  cachedCsrfToken = payload.csrfToken;
  return cachedCsrfToken;
}

async function api(request, method, apiPath, body) {
  const headers = { "cache-control": "no-store" };
  const options = { method, headers };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    headers["X-CSRF-Token"] = await getCsrf(request);
    options.data = body;
  }
  const response = await request.fetch(`${API_ORIGIN}${apiPath}`, options);
  if (API_THROTTLE_MS) await sleep(API_THROTTLE_MS);
  const payload = await response.json().catch(async () => ({ raw: await response.text().catch(() => "") }));
  if (!response.ok()) {
    throw new Error(`${method} ${apiPath} failed: ${response.status()} ${JSON.stringify(payload)}`);
  }
  return payload.data ?? payload;
}

function normalizeCandidateName(value) {
  return String(value || "Candidate").replace(/\s+/g, " ").trim();
}

function findLiveInternalData() {
  const db = getDb();
  const tenant = row(db, "SELECT id FROM tenants ORDER BY id LIMIT 1");
  const recruiter = row(db, `
    SELECT u.id, u.full_name
    FROM users u
    WHERE u.tenant_id = ?
    ORDER BY CASE WHEN u.full_name LIKE '%Recruiter%' THEN 0 ELSE 1 END, u.id
    LIMIT 1
  `, tenant.id);
  const application = row(db, `
    SELECT
      a.id AS application_id,
      a.candidate_id,
      a.requisition_id,
      c.full_name AS candidate_name,
      p.title AS requisition_title
    FROM applications a
    JOIN candidates c ON c.id = a.candidate_id
    JOIN requisitions r ON r.id = a.requisition_id
    JOIN positions p ON p.id = r.position_id
    LEFT JOIN service_placements sp
      ON sp.tenant_id = a.tenant_id
      AND sp.application_id = a.id
    WHERE a.tenant_id = ?
      AND sp.id IS NULL
    ORDER BY a.updated_at DESC, a.id DESC
    LIMIT 1
  `, tenant.id);
  const requisition = application?.requisition_id
    ? row(db, `
        SELECT
          r.id,
          p.title,
          d.name AS department,
          TRIM(COALESCE(l.city, '') || CASE WHEN l.city IS NOT NULL AND l.country IS NOT NULL THEN ', ' ELSE '' END || COALESCE(l.country, '')) AS location
        FROM requisitions r
        JOIN positions p ON p.id = r.position_id
        LEFT JOIN departments d ON d.id = p.department_id
        LEFT JOIN locations l ON l.id = p.location_id
        WHERE r.id = ?
      `, application.requisition_id)
    : row(db, `
        SELECT
          r.id,
          p.title,
          d.name AS department,
          TRIM(COALESCE(l.city, '') || CASE WHEN l.city IS NOT NULL AND l.country IS NOT NULL THEN ', ' ELSE '' END || COALESCE(l.country, '')) AS location
        FROM requisitions r
        JOIN positions p ON p.id = r.position_id
        LEFT JOIN departments d ON d.id = p.department_id
        LEFT JOIN locations l ON l.id = p.location_id
        WHERE r.tenant_id = ?
        ORDER BY r.updated_at DESC, r.id DESC
        LIMIT 1
      `, tenant.id);

  if (!tenant?.id || !recruiter?.id || !application?.application_id || !requisition?.id) {
    throw new Error("The live database must contain at least one tenant, staff user, requisition, candidate, and application before running this E2E sweep.");
  }
  return {
    tenant,
    recruiter,
    application,
    requisition
  };
}

async function runClientWorkflow(request) {
  const { recruiter, application, requisition } = findLiveInternalData();
  const baseName = unique("QA Corporate Client");
  const client = await api(request, "POST", "/api/recruitment-services/clients", {
    name: baseName,
    client_type: "Corporate Client",
    industry: "Enterprise technology services",
    region: "GCC / MEA",
    status: "Prospect",
    primary_contact: {
      name: "QA Client Sponsor",
      email: `qa.client.${Date.now()}@example.com`,
      phone: "+971500000100"
    },
    metadata: { source: "button-by-button-e2e-sweep", evidence_stamp: stamp }
  });

  const verifiedClient = await api(request, "POST", `/api/recruitment-services/clients/${client.client.id}/verify`, {
    reason: "QA verified enterprise prerequisites before activating the account."
  });
  const approvedClient = await api(request, "POST", `/api/recruitment-services/clients/${client.client.id}/approve`, {
    reason: "QA approved the client account for live service delivery."
  });

  const contract = await api(request, "POST", "/api/recruitment-services/contracts", {
    service_client_id: client.client.id,
    fee_model: "contingency",
    fee_percentage: 15,
    payment_terms_days: 30,
    replacement_days: 90,
    terms: {
      payment_trigger: "candidate start date",
      replacement_terms: "90 days from joining"
    }
  });

  const requirement = await api(request, "POST", "/api/recruitment-services/requirements", {
    service_client_id: client.client.id,
    service_contract_id: contract.contract.id,
    requisition_id: requisition.id,
    title: unique("QA Senior Delivery Consultant"),
    department: requisition.department || "Technology",
    location: requisition.location || "Dubai, UAE",
    priority: "High",
    required_skills: ["Stakeholder management", "Recruitment delivery", "GCC hiring"],
    target_start_date: "2026-08-20",
    fulfillment_strategy: { sourcing_channels: ["LinkedIn", "Bayt", "Portal"] },
    risk_summary: { qa: "created for client workflow evidence" }
  });

  const submittedRequirement = await api(request, "POST", `/api/recruitment-services/requirements/${requirement.requirement.id}/submit`, {
    reason: "QA submitted client hiring demand for service review."
  });
  const analysis = await api(request, "POST", `/api/recruitment-services/requirements/${requirement.requirement.id}/analyze`, {
    reason: "QA checked requirement feasibility before recruiter assignment."
  });
  const approvedRequirement = await api(request, "POST", `/api/recruitment-services/requirements/${requirement.requirement.id}/sales-approve`, {
    reason: "QA confirmed commercial readiness and moved demand into delivery."
  });

  const assignment = await api(request, "POST", `/api/recruitment-services/requirements/${requirement.requirement.id}/assign`, {
    primary_recruiter_id: recruiter.id,
    priority: "Critical",
    target_closure_date: "2026-08-10",
    reason: "QA assigned the client demand to a delivery recruiter."
  });

  const submission = await api(request, "POST", "/api/recruitment-services/submissions", {
    service_requirement_id: requirement.requirement.id,
    application_ids: [application.application_id],
    title: `QA shortlist for ${normalizeCandidateName(application.candidate_name)}`,
    recruiter_comments: "QA submission proves candidate delivery is connected to the client workflow."
  });

  const decision = await api(request, "POST", `/api/recruitment-services/submissions/${submission.submission.id}/decisions`, {
    application_id: application.application_id,
    decision: "Shortlist",
    reason: "QA client shortlisted the candidate for delivery evidence.",
    comments: "Proceed to placement and billing readiness."
  });

  const placement = await api(request, "POST", "/api/recruitment-services/placements", {
    service_requirement_id: requirement.requirement.id,
    application_id: application.application_id,
    joined_on: "2026-08-24",
    billable_amount: 38000,
    currency: "AED",
    joining_notes: "QA client confirmed joining for payment workflow evidence.",
    evidence: { confirmation: "QA E2E sweep" }
  });

  const billing = await api(request, "POST", `/api/recruitment-services/placements/${placement.placement.id}/billing-instructions`, {
    billing_contact_name: "QA Client Finance",
    billing_contact_email: "qa.finance@example.com",
    purchase_order_ref: `QA-PO-${stamp.slice(0, 10)}`,
    notes: "QA generated billing instruction after joining confirmation."
  });

  const billingSubmitted = await api(request, "POST", `/api/recruitment-services/billing-instructions/${billing.billing_instruction.id}/submit`, {
    reason: "QA submitted billing instruction to finance control."
  });
  const billingApproved = await api(request, "POST", `/api/recruitment-services/billing-instructions/${billing.billing_instruction.id}/approve`, {
    reason: "QA approved billing instruction for invoice creation."
  });

  const invoice = await api(request, "POST", "/api/recruitment-services/invoices", {
    service_billing_instruction_id: billing.billing_instruction.id,
    invoice_date: "2026-08-25"
  });
  const invoiceSubmitted = await api(request, "POST", `/api/recruitment-services/invoices/${invoice.invoice.id}/submit`, {
    reason: "QA submitted invoice package to client finance."
  });
  const invoiceAcknowledged = await api(request, "POST", `/api/recruitment-services/invoices/${invoice.invoice.id}/acknowledge`, {
    reason: "QA client acknowledged invoice."
  });
  const partialPayment = await api(request, "POST", `/api/recruitment-services/invoices/${invoice.invoice.id}/payments`, {
    amount: 2000,
    received_on: "2026-09-01",
    payment_reference: `QA-PARTIAL-${stamp}`
  });
  const finalPayment = await api(request, "POST", `/api/recruitment-services/invoices/${invoice.invoice.id}/payments`, {
    amount: partialPayment.invoice.balance_due,
    received_on: "2026-09-05",
    payment_reference: `QA-FINAL-${stamp}`
  });

  const affiliate = await api(request, "POST", "/api/recruitment-services/clients", {
    name: unique("QA Affiliate Company"),
    client_type: "Affiliate Company",
    industry: "Recruitment partner",
    region: "GCC / MEA",
    status: "Prospect",
    primary_contact: {
      name: "QA Affiliate Sponsor",
      email: `qa.affiliate.${Date.now()}@example.com`,
      phone: "+971500000101"
    },
    metadata: { source: "button-by-button-e2e-sweep", evidence_stamp: stamp }
  });

  const finalDashboard = await api(request, "GET", "/api/recruitment-services/dashboard");

  return {
    ids: {
      client_id: client.client.id,
      client_code: client.client.client_code,
      contract_id: contract.contract.id,
      requirement_id: requirement.requirement.id,
      requirement_code: requirement.requirement.requirement_code,
      assignment_id: assignment.assignment?.id,
      submission_id: submission.submission.id,
      placement_id: placement.placement.id,
      billing_instruction_id: billing.billing_instruction.id,
      invoice_id: invoice.invoice.id,
      affiliate_client_id: affiliate.client.id,
      linked_requisition_id: requisition.id,
      linked_application_id: application.application_id
    },
    statuses: {
      client_after_verify: verifiedClient.client.status,
      client_after_approve: approvedClient.client.status,
      requirement_after_submit: submittedRequirement.requirement.status,
      requirement_analysis_model: analysis.analysis?.workflow_model,
      requirement_after_sales_approve: approvedRequirement.requirement.status,
      placement_after_create: placement.placement.status,
      billing_after_create: billing.billing_instruction.status,
      billing_after_submit: billingSubmitted.billing_instruction.status,
      billing_after_approve: billingApproved.billing_instruction.status,
      invoice_after_create: invoice.invoice.status,
      invoice_after_submit: invoiceSubmitted.invoice.status,
      invoice_after_acknowledge: invoiceAcknowledged.invoice.status,
      invoice_after_partial_payment: partialPayment.invoice.status,
      invoice_after_final_payment: finalPayment.invoice.status,
      affiliate_workflow_model: affiliate.client.workflow_model
    },
    money: {
      billable_amount: placement.placement.billable_amount,
      fee_amount: placement.fee_calculation?.fee_amount,
      invoice_total: invoice.invoice.total_amount,
      paid_total: finalPayment.invoice.amount_paid,
      final_balance_due: finalPayment.invoice.balance_due
    },
    linked_candidate: {
      candidate_id: application.candidate_id,
      candidate_name: application.candidate_name,
      application_id: application.application_id,
      requisition_id: requisition.id,
      requisition_title: requisition.title
    },
    final_dashboard_summary: finalDashboard.summary
  };
}

async function sweepUi(page, consoleEvents) {
  const screenshots = [];
  const routes = [];

  for (const target of serviceRoutes) {
    await page.goto(`${WEB_ORIGIN}${target.route}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    if (UI_STEP_DELAY_MS) await page.waitForTimeout(UI_STEP_DELAY_MS);
    await page.locator("body").waitFor({ state: "visible", timeout: 10000 });
    const bodyText = (await page.locator("body").innerText({ timeout: 10000 })).replace(/\s+/g, " ").trim();
    const hasErrorBanner = /Request failed|Failed to fetch|Unexpected server error/i.test(bodyText);
    const headingMatch = target.heading.test(bodyText);
    const controls = await page.locator("button, a, input, select, textarea, [role='button'], [role='link'], [tabindex]").evaluateAll((nodes) =>
      nodes
        .filter((node) => {
          const style = window.getComputedStyle(node);
          return style.visibility !== "hidden" && style.display !== "none" && node.getClientRects().length > 0;
        })
        .map((node) => {
          const tag = node.tagName.toLowerCase();
          const type = node.getAttribute("type");
          const label =
            node.innerText ||
            node.getAttribute("aria-label") ||
            node.getAttribute("title") ||
            node.getAttribute("placeholder") ||
            node.getAttribute("value") ||
            node.name ||
            node.id ||
            "";
          return {
            text: label.replace(/\s+/g, " ").trim(),
            tag,
            type,
            href: node.getAttribute("href")
          };
        })
        .filter((item) => item.text || ["select", "input", "textarea"].includes(item.tag))
        .slice(0, 80)
    );
    const screenshotPath = path.join(evidenceDir, `${target.name}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: false });
    screenshots.push(screenshotPath);
    routes.push({
      ...target,
      url: page.url(),
      text_length: bodyText.length,
      heading_match: headingMatch,
      has_error_banner: hasErrorBanner,
      visible_control_count: controls.length,
      visible_controls: controls
    });
    if (bodyText.length < 100 || hasErrorBanner || !headingMatch) {
      throw new Error(`UI sweep failed on ${target.route}: length=${bodyText.length}, errorBanner=${hasErrorBanner}, headingMatch=${headingMatch}`);
    }
  }

  await page.goto(`${WEB_ORIGIN}/app/recruitment-services`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  const tabProof = [];
  const tabs = [
    { text: "Overview", expect: /Service workstreams|Internal recruitment bridge|Client Services/i },
    { text: "Client Onboarding", expect: /Enterprise client registration|Company profile/i },
    { text: "Client Accounts", expect: /Client accounts|Active service accounts/i },
    { text: "Client Requirements", expect: /Client requirements|Requirement/i },
    { text: "Service Assignments", expect: /Service assignments|Assignment/i },
    { text: "Client Submissions", expect: /Client submissions|Submission/i },
    { text: "Placement Finance", expect: /Placement finance|Invoice|Placement/i }
  ];
  for (const tab of tabs) {
    const locator = page.getByRole("button", { name: tab.text }).or(page.getByRole("link", { name: tab.text })).first();
    if (await locator.count()) {
      await locator.click();
      await page.waitForTimeout(Math.max(250, UI_STEP_DELAY_MS));
      const bodyText = (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
      tabProof.push({ label: tab.text, clicked: true, expected_text_found: tab.expect.test(bodyText), url: page.url() });
    } else {
      tabProof.push({ label: tab.text, clicked: false, expected_text_found: false, url: page.url() });
    }
  }

  const relevantConsole = consoleEvents.filter((entry) =>
    ["error", "warning"].includes(entry.type) &&
    !/favicon|DevTools|Download the React DevTools/i.test(entry.text)
  );

  return {
    routes,
    tabProof,
    screenshots,
    console: relevantConsole
  };
}

async function main() {
  await ensureDir(evidenceDir);
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    ignoreHTTPSErrors: true
  });
  const page = await context.newPage();
  const consoleEvents = [];
  const pageErrors = [];
  const requestFailures = [];

  page.on("console", (message) => consoleEvents.push({ type: message.type(), text: message.text(), location: message.location() }));
  page.on("pageerror", (error) => pageErrors.push({ message: error.message, stack: error.stack }));
  page.on("requestfailed", (request) => requestFailures.push({
    url: request.url(),
    method: request.method(),
    failure: request.failure()?.errorText
  }));

  let report;
  try {
    const auth = await authenticate(context, page.request);
    const health = await api(page.request, "GET", "/api/health");
    if (RATE_LIMIT_COOLDOWN_MS) await sleep(RATE_LIMIT_COOLDOWN_MS);
    const ui = await sweepUi(page, consoleEvents);
    if (AFTER_UI_COOLDOWN_MS) await sleep(AFTER_UI_COOLDOWN_MS);
    const workflow = await runClientWorkflow(page.request);

    report = {
      ok: true,
      generated_at: new Date().toISOString(),
      environment: {
        web_origin: WEB_ORIGIN,
        api_origin: API_ORIGIN,
        viewport: { width: 1440, height: 950 },
        browser_path: "Playwright fallback after the in-app Browser tool target closed during this verification pass."
      },
      auth,
      health,
      workflow,
      ui,
      page_errors: pageErrors,
      request_failures: requestFailures.filter((entry) => !/favicon/i.test(entry.url))
    };

    if (report.ui.console.length || report.page_errors.length || report.request_failures.length) {
      report.ok = false;
    }
  } finally {
    await browser.close();
  }

  const reportPath = path.join(evidenceDir, "evidence.json");
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  if (!report.ok) {
    console.error(JSON.stringify({ ok: false, evidenceDir, reportPath }, null, 2));
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify({
    ok: true,
    evidenceDir,
    reportPath,
    screenshots: report.ui.screenshots,
    clientWorkflow: report.workflow.ids,
    finalInvoiceStatus: report.workflow.statuses.invoice_after_final_payment,
    finalBalanceDue: report.workflow.money.final_balance_due
  }, null, 2));
}

main().catch(async (error) => {
  await ensureDir(evidenceDir).catch(() => {});
  const reportPath = path.join(evidenceDir, "evidence.json");
  await fs.writeFile(reportPath, JSON.stringify({
    ok: false,
    generated_at: new Date().toISOString(),
    environment: { web_origin: WEB_ORIGIN, api_origin: API_ORIGIN },
    error: { message: error.message, stack: error.stack }
  }, null, 2)).catch(() => {});
  console.error(error);
  process.exitCode = 1;
});
