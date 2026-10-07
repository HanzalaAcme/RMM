import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import ClientPortal from "../../src/modules/ClientPortal/index.jsx";
import { api } from "../../src/services/api.js";

vi.mock("../../src/services/api.js", () => ({ API_BASE: "", api: vi.fn() }));

const account = {
  id: 7,
  client_code: "SVC-CLI-0007",
  name: "Example Company",
  primary_contact_name: "Example Contact",
  primary_contact_email: "contact@example.test",
  portal_credential_status: "pending_verification",
  status: "Pending Approval"
};

function open(view) {
  window.history.replaceState({}, "", `/client-register?view=${view}`);
  return render(<ClientPortal />);
}

async function submitRegistration(result) {
  api.mockResolvedValueOnce(result);
  open("signup");
  for (const [label, value] of [
    ["Full Name", "Example Contact"],
    ["Email", "contact@example.test"],
    ["Your Role", "Recruiter"],
    ["Password", "Example-Pass123!"],
    ["Confirm Password", "Example-Pass123!"]
  ]) fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Next", exact: true }));
  expect(api).not.toHaveBeenCalled();
  for (const [label, value] of [
    ["Company Name", "Example Company"],
    ["Sector", "Technology"],
    ["Phone Number", "+971500000000"],
    ["City", "Dubai"]
  ]) fireEvent.change(screen.getByLabelText(label, { exact: true }), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Create Account" }));
  await screen.findByRole("heading", { name: "Your registration is waiting for approval" });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("client registration and verification feedback", () => {
  it("retains delivery results and tells the client to verify before signing in", async () => {
    const result = { client: account, email_delivery: { sent: true }, verification_delivery: { sent: true } };
    await submitRegistration(result);
    expect(api).toHaveBeenCalledWith("/api/client-portal/accounts", expect.objectContaining({ method: "POST" }));
    expect(screen.getByText("A confirmation email was sent to contact@example.test.")).toBeInTheDocument();
    expect(screen.getByText(/Check your inbox.*verify your business email before signing in/i)).toBeInTheDocument();
    const saved = JSON.parse(window.localStorage.getItem("acmeGlobalHubClientAccount"));
    expect(saved.email_delivery).toEqual(result.email_delivery);
    expect(saved.verification_delivery).toEqual(result.verification_delivery);
    cleanup();
    render(<ClientPortal />);
    expect(screen.getByText(/Check your inbox.*verify your business email before signing in/i)).toBeInTheDocument();
  });

  it("explains failed verification delivery without promising a nonexistent retry", async () => {
    await submitRegistration({
      client: account,
      email_delivery: { sent: false, skipped: true, reason: "email_not_configured" },
      verification_delivery: { sent: false, skipped: true, reason: "email_not_configured" }
    });
    expect(screen.getByText(/verification email could not be sent.*Contact ACME Global Hub/i)).toBeInTheDocument();
    expect(screen.queryByText(/will retry/i)).not.toBeInTheDocument();
  });

  it("does not invent delivery failure or ask a verified pending client to verify again", async () => {
    api.mockResolvedValueOnce({ client: { ...account, portal_credential_status: "active" }, access: "pending_approval" });
    open("login");
    fireEvent.change(screen.getByLabelText("Business email"), { target: { value: account.primary_contact_email } });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "Example-Pass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Open workspace" }));
    await screen.findByRole("heading", { name: "Your registration is waiting for approval" });
    expect(screen.getByText(/Your business email is verified/i)).toBeInTheDocument();
    expect(screen.queryByText(/could not be sent/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/verify your business email before signing in/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/After you verify your business email/i)).not.toBeInTheDocument();
  });

  it("submits a verification-link token and shows the result", async () => {
    api.mockResolvedValueOnce({ message: "Email verified. Your registration remains in the ACME approval queue." });
    window.history.replaceState({}, "", "/client-register?view=verify-email&token=synthetic-verification-token");
    render(<ClientPortal />);
    await screen.findByText("Email verified. Your registration remains in the ACME approval queue.");
    expect(api).toHaveBeenCalledWith("/api/client-portal/verify-email", {
      method: "POST", body: JSON.stringify({ token: "synthetic-verification-token" })
    });
  });

  it("shows an expired verification-link error", async () => {
    api.mockRejectedValueOnce(new Error("Verification link is invalid or expired."));
    window.history.replaceState({}, "", "/client-register?view=verify-email&token=expired-test-token");
    render(<ClientPortal />);
    expect(await screen.findByText("Verification link is invalid or expired.")).toBeInTheDocument();
  });

  it.each([
    "Verify your business email before signing in. (CLIENT_EMAIL_VERIFICATION_REQUIRED)",
    "Invalid client email or password. (CLIENT_PORTAL_INVALID_CREDENTIALS)",
    "Unexpected server error (UNEXPECTED_SERVER_ERROR)"
  ])("preserves the API login error: %s", async (message) => {
    api.mockRejectedValueOnce(new Error(message));
    open("login");
    fireEvent.change(screen.getByLabelText("Business email"), { target: { value: account.primary_contact_email } });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "Example-Pass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Open workspace" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(message));
    expect(screen.queryByText("Please enter your correct credentials")).not.toBeInTheDocument();
  });
});
