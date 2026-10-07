import assert from "node:assert/strict";
import { test } from "node:test";
import { buildClientPortalEmail } from "../../server/services/client-portal-email.service.js";

const url = "https://recruitment-model.vercel.app/client-register?view=verify-email&token=example-test-token";
const client = { primary_contact_name: "Example Contact" };

test("verification instructions appear in both email alternatives with a clickable link", () => {
  const email = buildClientPortalEmail({
    client,
    subject: "Verify your client email",
    lines: [`Verify your business email within 24 hours: ${url}`, "ACME will review your registration."],
    action: { url, label: "Verify business email" }
  });
  assert.equal(email.subject, "Verify your client email");
  assert.ok(email.text.includes(url));
  assert.ok(email.html.includes("Verify your business email within 24 hours:"));
  assert.ok(email.html.includes('href="https://recruitment-model.vercel.app/client-register?view=verify-email&amp;token=example-test-token"'));
  assert.ok(email.html.includes(">Verify business email</a>"));
});

test("HTML escapes contact names, body text and action labels", () => {
  const email = buildClientPortalEmail({
    client: { primary_contact_name: '<img src=x onerror="alert(1)">' },
    lines: ["Review <script>alert(1)</script> & confirm"],
    action: { url, label: "Verify <email> & continue" }
  });
  assert.ok(!email.html.includes("<img"));
  assert.ok(!email.html.includes("<script>"));
  assert.ok(email.html.includes("Review &lt;script&gt;alert(1)&lt;/script&gt; &amp; confirm"));
  assert.ok(email.html.includes("Verify &lt;email&gt; &amp; continue</a>"));
});

test("explicit HTML paragraphs retain their existing meaning", () => {
  const email = buildClientPortalEmail({ client, lines: ["Plain-text wording"], htmlLines: ["HTML wording", ""] });
  assert.ok(email.text.includes("Plain-text wording"));
  assert.ok(email.html.includes("<p>HTML wording</p>"));
  assert.ok(!email.html.includes("Plain-text wording"));
});

test("unsafe action schemes are not rendered as links", () => {
  const email = buildClientPortalEmail({ client, lines: ["Contact ACME"], action: { url: "javascript:alert(1)", label: "Open" } });
  assert.ok(!email.html.includes("href="));
  assert.ok(!email.html.includes("javascript:"));
});
