import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Candidates from "../../src/modules/Candidates/index.jsx";
import RouteRecordPanel from "../../src/components/Common/RouteRecordPanel.jsx";
import { api } from "../../src/services/api.js";

vi.mock("../../src/services/api.js", () => ({ api: vi.fn(), apiForm: vi.fn() }));

const candidate = {
  id: 11, full_name: "Sample Candidate", email: "old@example.test", phone: "12345678",
  profile: { current_company: "Old Company", current_designation: "Engineer" },
  applications: [
    { id: 21, requisition_id: 31, req_code: "REQ-31", requisition_title: "Analyst", stage: "Applied", status: "Active", can_act: true },
    { id: 22, requisition_id: 32, req_code: "REQ-32", requisition_title: "Engineer", stage: "Applied", status: "Active", can_act: true },
    { id: 23, requisition_id: 33, req_code: "REQ-33", requisition_title: "Restricted role", stage: "Applied", status: "Active", can_act: false }
  ]
};

beforeEach(() => { vi.mocked(api).mockReset(); });
afterEach(cleanup);

function renderProfile(props = {}) {
  return render(<RouteRecordPanel data={{ type: "candidate", record: candidate }} role="Recruiter" onCandidateChanged={vi.fn()} {...props} />);
}

describe("Candidate actions", () => {
  it("shows a single action on the directory card", () => {
    const navigate = vi.fn();
    render(<Candidates data={{ candidates: [candidate] }} role="Recruiter" onNavigate={navigate} />);
    const card = screen.getByText("Sample Candidate").closest("article");
    const buttons = within(card).getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveAccessibleName("View profile");
    fireEvent.click(buttons[0]);
    expect(navigate).toHaveBeenCalledWith("/app/candidates/11");
  });

  it("prefills the current profile and saves only edited fields", async () => {
    vi.mocked(api).mockResolvedValue({});
    const refresh = vi.fn();
    renderProfile({ onCandidateChanged: refresh });
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit candidate profile" });
    expect(within(dialog).getByLabelText("Current designation")).toHaveValue("Engineer");
    expect(within(dialog).getByLabelText("Current company")).toHaveValue("Old Company");
    expect(within(dialog).getByLabelText("Phone")).toHaveValue("12345678");
    expect(within(dialog).getByRole("button", { name: "Save profile" })).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "updated@example.test" } });
    fireEvent.change(within(dialog).getByLabelText("Current designation"), { target: { value: "Lead Engineer" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(api).toHaveBeenCalledWith("/api/candidates/11/profile", {
      method: "PATCH", body: JSON.stringify({ email: "updated@example.test", current_designation: "Lead Engineer" })
    });
    expect(screen.getByRole("status")).toHaveTextContent("Candidate profile updated.");
  });

  it("removes only the selected accessible requisition link", async () => {
    vi.mocked(api).mockResolvedValue({});
    renderProfile();
    const application = screen.getByText("REQ-32 - Engineer").closest("article");
    const restricted = screen.getByText("REQ-33 - Restricted role").closest("article");
    expect(within(restricted).queryByRole("button", { name: "Manage application" })).toBeNull();
    fireEvent.click(within(application).getByRole("button", { name: "Manage application" }));
    await within(application).findByLabelText("Next recruitment step");
    fireEvent.click(within(application).getByRole("button", { name: "Remove from requisition" }));
    const dialog = screen.getByRole("dialog", { name: "Remove from requisition" });
    expect(within(dialog).getByText("REQ-32")).toBeVisible();
    expect(within(dialog).queryByRole("combobox")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirm removal" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(api).toHaveBeenCalledWith("/api/requisitions/32/applications/22", { method: "DELETE" });
    expect(await screen.findByText("Candidate removed from REQ-32.")).toBeVisible();
    expect(screen.getByText("Sample Candidate")).toBeVisible();
  });

  it("queues phone screening from the application the recruiter selected", async () => {
    vi.mocked(api).mockResolvedValue({});
    renderProfile();
    const application = screen.getByText("REQ-32 - Engineer").closest("article");
    fireEvent.click(within(application).getByRole("button", { name: "Manage application" }));
    fireEvent.change(await within(application).findByLabelText("Next recruitment step"), { target: { value: "ai_call" } });
    fireEvent.click(within(application).getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("AI phone screening queued.")).toBeVisible();
    expect(api).toHaveBeenCalledWith("/api/ai-insights/interview-calls/queue", {
      method: "POST", body: JSON.stringify({ application_id: 22, call_type: "phone_screen", minutes_from_now: 30 })
    });
  });

  it("offers attachment on an unassigned profile and shows approved requisitions", () => {
    renderProfile({
      data: { type: "candidate", record: { ...candidate, applications: [] } },
      requisitions: [
        { id: 31, status: "Open", req_code: "REQ-31", title: "Analyst" },
        { id: 32, status: "Draft", req_code: "REQ-32", title: "Engineer" }
      ]
    });
    fireEvent.click(screen.getByRole("button", { name: "Attach requisition" }));
    const select = screen.getByLabelText("Requisition to attach");
    expect(within(select).getByRole("option", { name: /REQ-31/ })).toBeVisible();
    expect(within(select).queryByRole("option", { name: /REQ-32/ })).toBeNull();
  });

  it("keeps the draft available on a failed save", async () => {
    vi.mocked(api).mockImplementation(async () => { throw new Error("Another candidate already uses this email."); });
    renderProfile({ role: "TA Lead" });
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit candidate profile" });
    fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "duplicate@example.test" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save profile" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Another candidate");
    expect(within(dialog).getByLabelText("Email")).toHaveValue("duplicate@example.test");
  });
});
