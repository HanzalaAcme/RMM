import crypto from "node:crypto";
import { expect, test } from "@playwright/test";
import { getDb, insert, nowIso } from "../../server/db.js";
import { roleProfiles } from "../../src/config/navigation.js";
import { displayRoleLabel } from "../../src/utils/roleLabels.js";

const WEB_ORIGIN = process.env.PW_WEB_ORIGIN || "http://127.0.0.1:5173";
const API_ORIGIN = process.env.PW_API_ORIGIN || "http://127.0.0.1:4141";

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function todayLocalDateTime(hour = "09:30") {
  const today = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}T${hour}`;
}

async function authenticateStaff(page, role = "Admin") {
  const db = getDb();
  const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
  if (!tenant?.id) return false;
  const user = db.prepare(`
    SELECT u.id
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ? AND r.name = ?
    ORDER BY u.id
    LIMIT 1
  `).get(tenant.id, role);
  if (!user?.id) return false;
  const token = `pw-admin-${crypto.randomUUID()}`;
  insert(db, "user_sessions", {
    tenant_id: tenant.id,
    actor_type: "staff",
    user_id: user.id,
    candidate_id: null,
    session_token_hash: sha256(token),
    device_hash: `pw-device-${token}`,
    ip_hash: `pw-ip-${token}`,
    user_agent_hash: `pw-agent-${token}`,
    status: "active",
    issued_at: nowIso(),
    expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    revoked_at: null,
    last_seen_at: nowIso()
  });
  await page.context().clearCookies();
  await page.context().addCookies([
    {
      name: "rmm_session",
      value: token,
      url: WEB_ORIGIN,
      httpOnly: true,
      sameSite: "Lax"
    },
    {
      name: "rmm_session",
      value: token,
      url: API_ORIGIN,
      httpOnly: true,
      sameSite: "Lax"
    }
  ]);
  const response = await page.request.get(`${API_ORIGIN}/api/auth/me`, {
    headers: {
      cookie: `rmm_session=${encodeURIComponent(token)}`,
      "cache-control": "no-store"
    }
  });
  const auth = await response.json().catch(() => ({}));
  if (auth.authenticated) {
    await page.addInitScript(({ userId, userRole }) => {
      localStorage.setItem(`rmm:onboarding:${userId}:${userRole}`, "complete");
    }, { userId: auth.actor.id, userRole: displayRoleLabel(auth.role) });
  }
  return Boolean(auth.authenticated);
}

async function dismissOnboardingIfPresent(page) {
  const closeButton = page.getByRole("button", { name: "Got it", exact: true });
  if (await closeButton.isVisible().catch(() => false)) await closeButton.click();
}

test("loads the enterprise shell or secure setup screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("body")).toContainText(/ACME|Setup token|Talent command|Applicant Portal|Sign in to Recruitment Management/i);
});

test("staff opening a new tab keeps the shared session until explicit sign-out", async ({ page, context }) => {
  expect(await authenticateStaff(page), "an authenticated staff fixture is required").toBe(true);
  const session = (await context.cookies(WEB_ORIGIN)).find((cookie) => cookie.name === "rmm_session");
  expect(session).toBeDefined();
  const authWithOriginalSession = async () => {
    const response = await page.request.get(API_ORIGIN + "/api/auth/me", {
      headers: { cookie: "rmm_session=" + encodeURIComponent(session.value), "cache-control": "no-store" }
    });
    expect(response.ok()).toBe(true);
    return response.json();
  };

  await page.goto("/app/admin");
  await expect(page.getByRole("heading", { name: "Super Admin Settings" })).toBeVisible();

  const secondTab = await context.newPage();
  await secondTab.goto("/app/admin");
  await expect(secondTab.getByRole("heading", { name: "Super Admin Settings" })).toBeVisible({ timeout: 20000 });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Super Admin Settings" })).toBeVisible();
  expect((await authWithOriginalSession()).authenticated).toBe(true);

  await secondTab.getByTitle(/^Signed in as /).click();
  await secondTab.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(secondTab).toHaveURL(/\/client-register\?view=employee-login$/);
  expect((await authWithOriginalSession()).authenticated).toBe(false);

  await expect(page.locator(".login-panel")).toBeVisible({ timeout: 25000 });
});

test("staff header fits a narrow phone without crowding the workspace", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  expect(await authenticateStaff(page)).toBeTruthy();
  await page.goto("/app/command");
  await dismissOnboardingIfPresent(page);

  const header = page.locator(".command-bar");
  const search = header.getByRole("textbox", { name: "Search workspace" });
  const navigation = header.getByRole("button", { name: "Open navigation" });
  const notifications = header.getByRole("button", { name: "Notifications" });
  await expect(search).toBeVisible();
  await expect(header.getByRole("button", { name: "Quick create" })).toBeVisible();
  await expect(notifications).toBeVisible();

  const box = await header.boundingBox();
  const bell = await notifications.boundingBox();
  expect(box.height).toBeLessThan(170);
  expect(bell.x + bell.width).toBeLessThanOrEqual(320);

  await navigation.click();
  await expect(page.locator("#rmm-sidebar")).toBeVisible();
  await page.locator("#rmm-sidebar").getByRole("button", { name: "Planning Module" }).click();
  await expect(page.getByRole("heading", { name: "Planning Module", exact: true })).toBeVisible();
});

test("right-side workspace scrolls without clipping", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "desktop/tablet shell scroll checks are covered above phone width");
  test.skip(!(await authenticateStaff(page)), "no local tenant available for authenticated shell test");
  await page.goto("/app/admin");
  await expect(page.getByRole("heading", { name: "Super Admin Settings" })).toBeVisible();
  const layout = await page.evaluate(() => {
    const scroll = document.querySelector(".main-content-scroll");
    const title = document.querySelector(".module-header h1");
    const sidebar = document.querySelector(".sidebar");
    if (scroll) scroll.scrollTo({ top: scroll.scrollHeight, behavior: "instant" });
    return {
      canScroll: scroll ? scroll.scrollHeight > scroll.clientHeight && scroll.scrollTop > 0 : false,
      scrollOverflow: scroll ? getComputedStyle(scroll).overflowY : null,
      titleX: title?.getBoundingClientRect().x ?? -1,
      bodyHorizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
      sidebarNavOverflow: sidebar?.querySelector("nav") ? getComputedStyle(sidebar.querySelector("nav")).overflowY : null
    };
  });
  expect(layout.scrollOverflow).toBe("auto");
  expect(layout.canScroll).toBeTruthy();
  expect(layout.titleX).toBeGreaterThanOrEqual(0);
  expect(layout.bodyHorizontalOverflow).toBeFalsy();
  expect(layout.sidebarNavOverflow).toBe("auto");
});

test("admin action cards use real route links", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "admin action cards are validated on tablet and desktop layouts");
  test.skip(!(await authenticateStaff(page)), "no local tenant available for authenticated action-card test");
  await page.goto("/app/admin");
  const adminCard = page.getByRole("link", { name: /Review admin configuration/i });
  const integrationsCard = page.getByRole("link", { name: /Check integration readiness/i });
  const auditCard = page.getByRole("link", { name: /Review audit evidence/i });
  await expect(adminCard).toHaveAttribute("href", /\/app\/admin$/);
  await expect(integrationsCard).toHaveAttribute("href", /\/app\/integrations$/);
  await auditCard.click();
  await expect(page).toHaveURL(/\/app\/audit$/);
});

test("Super Admin manages employee access on a narrow screen", async ({ page }) => {
  expect(await authenticateStaff(page)).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto("/app/admin");
  await page.getByRole("button", { name: "Add employee" }).click();
  const employee = `Staff Test ${crypto.randomUUID().slice(0, 8)}`;
  let form = page.getByRole("form", { name: "Add employee" });
  await form.getByLabel("Full name").fill(employee);
  await form.getByLabel("Work email").fill(`staff-${crypto.randomUUID()}@example.com`);
  await form.getByLabel("Role", { exact: true }).selectOption("Recruiter");
  await form.getByLabel(/Designation/).fill("Recruitment Specialist");
  await form.getByLabel(/Initial password/).fill("Test-staff-password!2026");
  const overflow = await page.locator(".main-content-scroll").evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(2);
  await form.getByRole("button", { name: "Create employee" }).click();
  const row = page.locator(".staff-access-row").filter({ hasText: employee });
  await expect(row).toContainText("Recruiter");

  await row.getByRole("button", { name: "Edit role" }).click();
  form = page.getByRole("form", { name: `Edit role and designation for ${employee}` });
  await form.getByLabel("Role", { exact: true }).selectOption("Divisional Manager");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(row).toContainText("Divisional Manager");
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Revoke access" }).click();
  await expect(row).toContainText("Disabled");
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByRole("button", { name: "Restore access" }).click();
  await expect(row.getByRole("button", { name: "Revoke access" })).toBeEnabled();
});

test("integrations route renders provider readiness instead of a blank page", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "integration route visual coverage is validated above phone width");
  test.skip(!(await authenticateStaff(page)), "no local tenant available for integrations route test");
  await page.goto("/app/integrations");
  await expect(page.getByRole("heading", { name: /Integrations Hub/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Amazon Bedrock", exact: true }).last()).toBeVisible();
  await expect(page.getByRole("heading", { name: "SMTP / SendGrid Email", exact: true })).toBeVisible();
});

test("pipeline filters persist in URL query parameters", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "pipeline filter persistence is validated above phone width");
  test.skip(!(await authenticateStaff(page)), "no local tenant available for pipeline filter test");
  await page.goto("/app/pipeline");
  const filters = page.getByRole("group", { name: "Pipeline filters" });
  await filters.getByRole("combobox", { name: /^Stage\b/ }).selectOption("Interview");
  await expect(page).toHaveURL(/stage=Interview/);
  await filters.getByRole("combobox", { name: /^Minimum AI match\b/ }).selectOption("75");
  await expect(page).toHaveURL(/minScore=75/);
});

test("new requisition opens the real scrollable form", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "requisition dialog desktop/tablet behavior is covered above phone width");
  test.skip(!(await authenticateStaff(page)), "no local tenant available for requisition dialog test");
  await page.goto("/app/requisitions");
  await page.getByRole("button", { name: /New requisition/i }).click();
  await expect(page.getByRole("heading", { name: /Create requisition/i })).toBeVisible();
  await expect(page.getByLabel(/Role title/i)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Required skills" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "JD summary" })).toBeVisible();
  const dialog = page.locator(".requisition-dialog");
  const body = page.locator(".requisition-dialog__body");
  const footer = page.locator(".requisition-dialog__footer");
  await expect(dialog).toBeVisible();
  await expect(footer).toBeVisible();
  const bodyOverflow = await body.evaluate((node) => getComputedStyle(node).overflowY);
  expect(bodyOverflow).toBe("auto");
});

test("a fully approved requisition stays visible in the open queue", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await authenticateStaff(page)).toBeTruthy();
  const db = getDb();
  const template = db.prepare("SELECT * FROM requisitions ORDER BY id LIMIT 1").get();
  delete template.id;
  const code = `REQ-OPEN-${crypto.randomUUID().slice(0, 8)}`;
  const requisitionId = insert(db, "requisitions", {
    ...template,
    req_code: code,
    filled_openings: 0,
    approval_route: JSON.stringify(["Divisional Manager", "Sales - Business Development Manager"]),
    status: "Pending Approval",
    created_at: nowIso(),
    updated_at: nowIso()
  });
  insert(db, "requisition_approvals", { requisition_id: requisitionId, step_order: 1, approver_role: "Divisional Manager", status: "Pending" });
  insert(db, "requisition_approvals", { requisition_id: requisitionId, step_order: 2, approver_role: "Sales - Business Development Manager", status: "Waiting" });

  await page.goto("/app/requisitions");
  const queue = page.getByRole("region", { name: "Requisitions queue" });
  const card = queue.getByRole("listitem").filter({ hasText: code });
  const approve = card.getByRole("button", { name: "Approve step" });
  await approve.click();
  await expect(card).toContainText("Step 2 of 2");
  await expect(queue.getByRole("button", { name: /Awaiting approval/ })).toHaveAttribute("aria-pressed", "true");
  await approve.click();
  await expect(queue.getByRole("button", { name: /Open requisitions/ })).toHaveAttribute("aria-pressed", "true");
  await expect(queue.getByRole("list", { name: "Open requisitions" }).getByRole("listitem").first()).toContainText(code);
  await expect(card).toContainText("Just approved");
  await card.getByRole("link", { name: /View requisition/ }).click();
  await expect(page).toHaveURL(new RegExp(`/app/requisitions/${requisitionId}$`));
  await page.getByRole("button", { name: "View candidates" }).click();
  await expect(page.locator("#requisition-candidates")).toBeFocused();
  await page.getByRole("button", { name: "Back to open requisitions" }).click();
  await expect(queue.getByRole("list", { name: "Open requisitions" }).getByRole("listitem").filter({ hasText: code })).toBeVisible();
});

test("interviews page exposes the AI priority queue", async ({ page }) => {
  test.skip(!(await authenticateStaff(page)), "no local tenant available for priority queue test");
  await page.goto("/app/interviews");
  await expect(page.getByRole("heading", { name: /Interview Management/i })).toBeVisible();
  await expect(page.getByText("AI Interview Priority Planner")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Priority Queue" })).toBeVisible();
  const noRows = await page.getByText(/No priority results yet/i).isVisible().catch(() => false);
  if (noRows) await page.getByRole("button", { name: /Run planner/i }).click();
  await expect(page.locator(".priority-table-wrap tbody tr").first()).toBeVisible({ timeout: 15_000 });
});

test("recruitment planner creates tasks and schedules local meetings", async ({ page, viewport }) => {
  test.setTimeout(1_200_000);
  test.skip((viewport?.width || 0) < 700, "planner creation flow is covered above phone width");
  test.skip(!(await authenticateStaff(page)), "no local tenant available for planner test");
  const suffix = crypto.randomUUID().slice(0, 8);
  const taskTitle = `E2E planner follow-up ${suffix}`;
  const meetingTitle = `E2E planner meeting ${suffix}`;
  await page.goto("/app/planner");
  await expect(page.getByRole("heading", { name: "Planning Module", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Task board/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Meeting planner/i })).toBeVisible();
  await page.locator(".planner-filter-tabs").getByRole("button", { name: "All", exact: true }).click();
  await page.locator(".planner-task-board").getByRole("button", { name: /Add task/i }).click();
  await expect(page.getByRole("heading", { name: /Create task/i })).toBeVisible();
  await page.getByLabel("Title").fill(taskTitle);
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/tasks") && response.request().method() === "POST", { timeout: 300_000 }),
    page.getByRole("button", { name: /Create task/i }).click()
  ]);
  await expect(page.getByRole("heading", { name: taskTitle })).toBeVisible({ timeout: 150_000 });
  await page.locator(".planner-meetings").getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(page.getByRole("heading", { name: /Schedule meeting/i })).toBeVisible();
  await page.getByLabel("Title").fill(meetingTitle);
  await page.getByLabel("Start").fill(todayLocalDateTime());
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/meetings") && response.request().method() === "POST", { timeout: 300_000 }),
    page.getByRole("button", { name: /Schedule meeting/i }).click()
  ]);
  await expect(page.getByRole("heading", { name: meetingTitle })).toBeVisible({ timeout: 150_000 });
});

test("mobile navigation drawer opens when authenticated", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) > 500, "mobile drawer behavior only applies to phone-width projects");
  test.skip(!(await authenticateStaff(page)), "no local tenant available for mobile drawer test");
  await page.goto("/app/command");
  await dismissOnboardingIfPresent(page);
  await expect(page.locator(".mobile-nav-toggle")).toBeVisible();
  await expect(page.locator(".mobile-nav-toggle")).toHaveAttribute("aria-expanded", "false");
  await page.locator(".mobile-nav-toggle").click();
  await expect(page.locator(".mobile-nav-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".sidebar.open")).toBeVisible();
  await page.locator(".sidebar-close").click();
  await expect(page.locator(".sidebar.open")).toHaveCount(0);
});

async function expectWorkspaceFits(page, modules) {
  for (const key of modules) {
    const route = `/app/${key}`;
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.locator(`.focused-layout.module-${key}`)).toBeVisible();
    await expect(page.locator(".page-loading")).toHaveCount(0);
    await expect(page.locator(".main-content-scroll")).toBeVisible();
    await expect(page.locator(".focused-main")).toBeVisible();
    const layout = await page.locator(".main-content-scroll").evaluate((scroller) => ({
      pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
      workspaceOverflow: scroller.scrollWidth - scroller.clientWidth,
      toolbarOverlap: document.querySelector(".command-bar").getBoundingClientRect().bottom - scroller.getBoundingClientRect().top,
    }));
    expect(layout.pageOverflow, `${route} page overflow`).toBeLessThanOrEqual(2);
    expect(layout.workspaceOverflow, `${route} workspace overflow`).toBeLessThanOrEqual(2);
    expect(layout.toolbarOverlap, `${route} toolbar overlaps the scrollable content`).toBeLessThanOrEqual(2);
  }
}

test("authenticated modules fit the available viewport", async ({ page }) => {
  test.setTimeout(360_000);
  expect(await authenticateStaff(page)).toBeTruthy();
  await expectWorkspaceFits(page, roleProfiles.Admin.nav);
});

test("manager and sales modules fit the available viewport", async ({ page }) => {
  let managerAuthenticated = await authenticateStaff(page, "Divisional Manager");
  if (!managerAuthenticated) {
    const db = getDb();
    const company = db.prepare("SELECT id, tenant_id FROM companies ORDER BY id LIMIT 1").get();
    const role = db.prepare("SELECT id FROM roles WHERE name = 'Divisional Manager'").get();
    const userId = insert(db, "users", {
      tenant_id: company.tenant_id,
      full_name: "Responsive Layout Manager",
      email: "responsive-manager@acme.example",
      external_subject: "fixture|responsive-layout-manager",
      status: "active",
      avatar_initials: "RM",
    });
    insert(db, "user_roles", { user_id: userId, role_id: role.id });
    insert(db, "tenant_users", {
      tenant_id: company.tenant_id,
      company_id: company.id,
      user_id: userId,
      status: "active",
      created_at: nowIso(),
    });
    managerAuthenticated = await authenticateStaff(page, "Divisional Manager");
  }
  expect(managerAuthenticated).toBeTruthy();
  await expectWorkspaceFits(page, ["dm-approvals", "client-notifications"]);
  expect(await authenticateStaff(page, "Sales - Business Development Manager")).toBeTruthy();
  await expectWorkspaceFits(page, ["sales-command"]);
});

test("portal bookmarks and navigation resolve to the URL for the current page", async ({ page }) => {
  await page.goto("/client-register");
  await expect(page).toHaveURL(/\/client-portal$/);
  await expect(page.getByRole("heading", { name: "Manage hiring from request to placement" })).toBeVisible();
  await page.getByRole("button", { name: "Client sign in", exact: true }).last().click();
  await expect(page).toHaveURL(/\/client-portal\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Open your client workspace" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/client-portal$/);
  await expect(page.getByRole("heading", { name: "Manage hiring from request to placement" })).toBeVisible();

  await page.goto("/client-register?view=reset-password&token=old-link-test");
  await expect(page).toHaveURL(/\/client-portal\/reset-password\?token=old-link-test$/);
  await page.goto("/client-register?view=employee-login");
  await expect(page).toHaveURL(/\/staff\/sign-in$/);
  await expect(page.getByRole("heading", { name: /Sign in to Recruitment Management|Employee workspace/ })).toBeVisible();
  await page.goto("/client-portal/dashboard");
  await expect(page).toHaveURL(/\/client-portal\/sign-in$/);
});

test("client portal explains the hiring workflow and previews the workspace on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/client-portal");
  const preview = page.getByRole("group", { name: "Explore the sample workspace" });
  await preview.getByRole("button", { name: "Shortlists" }).click();
  await expect(preview.getByRole("button", { name: "Shortlists" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Ready for review", { exact: true })).toBeVisible();
  await preview.getByRole("button", { name: "Interviews" }).click();
  await expect(page.getByText("Scheduled", { exact: true })).toBeVisible();
  const stages = page.getByRole("list", { name: "Hiring stages" });
  await stages.getByRole("button", { name: "Shortlists", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Review candidates", exact: true })).toBeVisible();
  await expect(page.getByText(/The delivery team follows up on your shortlist decisions/)).toBeVisible();
  for (const [label, title] of [
    ["Interviews", "Coordinate interviews"],
    ["Offers", "From selection to placement"],
    ["Register", "Register your company"],
    ["Requisitions", "Submit a hiring request"]
  ]) {
    await stages.getByRole("button", { name: label, exact: true }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }
  await page.getByRole("link", { name: "Getting started", exact: true }).click();
  await expect(page).toHaveURL(/#getting-started$/);
  await expect(page.getByRole("heading", { name: "Registration and first request checklist" })).toBeVisible();
  const businessEmail = page.getByRole("checkbox", { name: "Business email and primary contact" });
  await businessEmail.check();
  await expect(page.getByRole("progressbar", { name: "Checklist progress" })).toHaveAttribute("value", "1");
  await businessEmail.uncheck();
  await expect(page.getByRole("progressbar", { name: "Checklist progress" })).toHaveAttribute("value", "0");
  await page.getByText("What is RMM?", { exact: true }).click();
  await expect(page.getByText(/the Recruitment Management Module is ACME/i)).toBeVisible();
  const width = await page.locator(".rmm-landing").evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(width).toBeLessThanOrEqual(2);
  await page.getByRole("link", { name: "Register your company", exact: true }).last().click();
  await expect(page).toHaveURL(/\/client-portal\/register$/);
});

test("client registration stays usable while resizing and submits for approval", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/client-register");
  await expect(page.getByRole("heading", { name: "Manage hiring from request to placement" })).toBeVisible();
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("navigation", { name: "Access your account" }).getByRole("button", { name: "Register company" }).click();
  await expect(page).toHaveURL(/\/client-portal\/register$/);
  await expect(page.getByRole("heading", { name: "Contact details" })).toBeVisible();

  const email = `responsive-${crypto.randomUUID()}@example.com`;
  const password = "Test-password-42!";
  await page.getByLabel("Full Name").fill("Responsive Test");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Your Role").selectOption("Recruiter");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: /Continue to company details/ }).click();
  await expect(page.getByRole("heading", { name: "Company details" })).toBeFocused();

  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue(email);
  await page.getByRole("button", { name: /Continue to company details/ }).click();
  await page.setViewportSize({ width: 390, height: 720 });
  await page.getByLabel("Company Name").fill("Responsive Test Company");
  await page.getByLabel("Client Type").selectOption("Corporate Client");
  await page.getByLabel("Sector").fill("Technology");
  await page.getByLabel("Phone Number").fill("+971501234567");
  await page.getByLabel("City").fill("Dubai");
  await page.getByLabel("Country").fill("UAE");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/\/client-portal\/approval-status$/);
  await expect(page.getByRole("heading", { name: "Your registration is waiting for approval" })).toBeVisible();
});
