import crypto from "node:crypto";
import { expect, test } from "@playwright/test";
import { getDb, insert, nowIso } from "../../server/db.js";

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

async function authenticateAsAdmin(page) {
  const db = getDb();
  const tenant = db.prepare("SELECT id FROM tenants ORDER BY id LIMIT 1").get();
  if (!tenant?.id) return false;
  const user = db.prepare(`
    SELECT u.id
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r ON r.id = ur.role_id
    WHERE u.tenant_id = ? AND r.name = 'Admin'
    ORDER BY u.id
    LIMIT 1
  `).get(tenant.id) || db.prepare("SELECT id FROM users WHERE tenant_id = ? ORDER BY id LIMIT 1").get(tenant.id);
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
  await page.addInitScript(() => {
    window.sessionStorage.setItem("rmm_tab_session_active", "true");
  });
  const response = await page.request.get(`${API_ORIGIN}/api/auth/me`, {
    headers: {
      cookie: `rmm_session=${encodeURIComponent(token)}`,
      "cache-control": "no-store"
    }
  });
  const auth = await response.json().catch(() => ({}));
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

test("right-side workspace scrolls without clipping", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "desktop/tablet shell scroll checks are covered above phone width");
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for authenticated shell test");
  await page.goto("/app/admin");
  await expect(page.getByRole("heading", { name: /System Settings/i })).toBeVisible();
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
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for authenticated action-card test");
  await page.goto("/app/admin");
  const adminCard = page.getByRole("link", { name: /Review admin configuration/i });
  const integrationsCard = page.getByRole("link", { name: /Check integration readiness/i });
  const auditCard = page.getByRole("link", { name: /Review audit evidence/i });
  await expect(adminCard).toHaveAttribute("href", /\/app\/admin$/);
  await expect(integrationsCard).toHaveAttribute("href", /\/app\/integrations$/);
  await auditCard.click();
  await expect(page).toHaveURL(/\/app\/audit$/);
});

test("integrations route renders provider readiness instead of a blank page", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "integration route visual coverage is validated above phone width");
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for integrations route test");
  await page.goto("/app/integrations");
  await expect(page.getByRole("heading", { name: /Integrations Hub/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Amazon Bedrock", exact: true }).last()).toBeVisible();
  await expect(page.getByRole("heading", { name: "SMTP / SendGrid Email", exact: true })).toBeVisible();
});

test("pipeline filters persist in URL query parameters", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "pipeline filter persistence is validated above phone width");
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for pipeline filter test");
  await page.goto("/app/pipeline");
  await page.locator(".pipeline-filterbar select").nth(0).selectOption("Interview");
  await expect(page).toHaveURL(/stage=Interview/);
  await page.locator(".pipeline-filterbar select").nth(2).selectOption("75");
  await expect(page).toHaveURL(/minScore=75/);
});

test("new requisition opens the real scrollable form", async ({ page, viewport }) => {
  test.skip((viewport?.width || 0) < 700, "requisition dialog desktop/tablet behavior is covered above phone width");
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for requisition dialog test");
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

test("interviews page exposes the AI priority queue", async ({ page }) => {
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for priority queue test");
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
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for planner test");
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
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for mobile drawer test");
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

test("core authenticated routes fit the available viewport", async ({ page }) => {
  test.skip(!(await authenticateAsAdmin(page)), "no local tenant available for responsive route test");
  const routes = [
    "/app/command",
    "/app/planner",
    "/app/requisitions",
    "/app/candidates",
    "/app/pipeline",
    "/app/interviews",
    "/app/admin"
  ];

  for (const route of routes) {
    await page.goto(route);
    await dismissOnboardingIfPresent(page);
    await expect(page.locator(".main-content-scroll")).toBeVisible();
    await expect(page.locator(".focused-main")).toBeVisible();
    const layout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      mainRight: document.querySelector(".focused-main")?.getBoundingClientRect().right ?? 0,
      mainLeft: document.querySelector(".focused-main")?.getBoundingClientRect().left ?? -1
    }));
    expect(layout.documentWidth, `${route} must not create page-level horizontal overflow`).toBeLessThanOrEqual(layout.viewportWidth + 1);
    expect(layout.mainLeft, `${route} content must start inside the viewport`).toBeGreaterThanOrEqual(0);
    expect(layout.mainRight, `${route} content must end inside the viewport`).toBeLessThanOrEqual(layout.viewportWidth + 1);
  }
});
