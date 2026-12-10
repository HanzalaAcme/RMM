import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Candidates from "../../src/modules/Candidates/index.jsx";
import { api } from "../../src/services/api.js";

vi.mock("../../src/services/api.js", () => ({ api: vi.fn(), apiForm: vi.fn() }));

const candidate = {
  id: 11, full_name: "Sample Candidate", email: "old@example.test", phone: "12345678",
  profile: { current_company: "Old Company", current_designation: "Engineer" },
  applications: [
    { id: 21, requisition_id: 31, req_code: "REQ-31", status: "Active", can_act: true },
    { id: 22, requisition_id: 32, req_code: "REQ-32", status: "Active", can_act: true },
    { id: 23, requisition_id: 33, req_code: "REQ-33", status: "Active", can_act: false }
  ]
};

beforeEach(() => { vi.mocked(api).mockReset(); });
afterEach(cleanup);

describe("Candidate directory maintenance", () => {
  it("prefills the current profile and saves only edited fields", async () => {
    vi.mocked(api).mockResolvedValue({});
    const refresh = vi.fn();
    render(<Candidates data={{ candidates: [candidate] }} role="Recruiter" onCandidateChanged={refresh} />);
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
    render(<Candidates data={{ candidates: [candidate] }} role="Recruiter" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove from requisition" }));
    const dialog = screen.getByRole("dialog", { name: "Remove from requisition" });
    expect(within(dialog).queryByRole("option", { name: "REQ-33" })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText("Requisition"), { target: { value: "22" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove candidate" }));
    await waitFor(() => expect(api).toHaveBeenCalledOnce());
    expect(api).toHaveBeenCalledWith("/api/requisitions/32/applications/22", { method: "DELETE" });
    expect(await screen.findByText("Candidate removed from REQ-32.")).toBeVisible();
    expect(screen.getByText("Sample Candidate")).toBeVisible();
  });

  it("keeps the draft available on a failed save", async () => {
    vi.mocked(api).mockImplementation(async () => { throw new Error("Another candidate already uses this email."); });
    render(<Candidates data={{ candidates: [candidate] }} role="TA Lead" />);
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    const dialog = screen.getByRole("dialog", { name: "Edit candidate profile" });
    fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "duplicate@example.test" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save profile" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Another candidate");
    expect(within(dialog).getByLabelText("Email")).toHaveValue("duplicate@example.test");
  });
});
