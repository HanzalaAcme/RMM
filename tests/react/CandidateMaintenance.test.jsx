import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Candidates from "../../src/modules/Candidates/index.jsx";
import { CandidateAttachPanel } from "../../src/modules/Requisitions/index.jsx";
import RouteRecordPanel from "../../src/components/Common/RouteRecordPanel.jsx";
import { api, apiForm } from "../../src/services/api.js";

vi.mock("../../src/services/api.js", () => ({ api: vi.fn(), apiForm: vi.fn() }));

const candidate = {
  id: 11, full_name: "Sample Candidate", email: "old@example.test", phone: "12345678",
  location: "Dubai", work_auth: "Authorized", nationality: "Not specified", currency: "AED",
  notice_period_days: 30, current_ctc: 1000, expected_ctc: 1300, source: "Referral",
  skills: ["Java"], languages: ["English"],
  profile: { current_company: "Old Company", current_designation: "Engineer", experience_years: 1, certifications: ["Sample Certificate"], linkedin_url: "https://www.linkedin.com/in/sample-profile/" },
  applications: [
    { id: 21, requisition_id: 31, req_code: "REQ-31", requisition_title: "Analyst", stage: "Applied", status: "Active", can_act: true },
    { id: 22, requisition_id: 32, req_code: "REQ-32", requisition_title: "Engineer", stage: "Applied", status: "Active", can_act: true },
    { id: 23, requisition_id: 33, req_code: "REQ-33", requisition_title: "Restricted role", stage: "Applied", status: "Active", can_act: false }
  ]
};

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(apiForm).mockReset();
});
afterEach(cleanup);

function renderProfile(props = {}) {
  return render(<RouteRecordPanel data={{ type: "candidate", record: candidate }} role="Recruiter" onCandidateChanged={vi.fn()} {...props} />);
}

describe("Candidate actions", () => {
  it("keeps application actions collapsed beside View profile", () => {
    const navigate = vi.fn();
    render(<Candidates data={{ candidates: [candidate] }} role="Recruiter" onNavigate={navigate} />);
    const card = screen.getByText("Sample Candidate").closest("article");
    const buttons = within(card).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    expect(within(card).getByRole("button", { name: "Applications" })).toHaveAttribute("aria-expanded", "false");
    expect(within(card).queryByRole("button", { name: "Manage application" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archived candidates" })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "View profile" }));
    expect(navigate).toHaveBeenCalledWith("/app/candidates/11");
  });

  it("presents contact details without the internal profile fields", () => {
    renderProfile();
    const details = within(screen.getByRole("heading", { name: "Contact and employment" }).closest("section"));
    expect(details.getByText("Nationality")).toBeVisible();
    expect(details.getByText("Expected CTC")).toBeVisible();
    for (const label of ["Currency", "Profile type", "Source reference"]) {
      expect(details.queryByText(label, { exact: true })).toBeNull();
    }
    fireEvent.click(details.getByRole("button", { name: "Edit profile" }));
    const dialog = within(screen.getByRole("dialog", { name: "Edit candidate profile" }));
    expect(dialog.getByLabelText("Nationality")).toBeVisible();
    for (const label of ["Currency", "Profile type", "Source reference"]) {
      expect(dialog.queryByLabelText(label)).toBeNull();
    }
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

  it("edits experience, LinkedIn, identity, compensation and skills from the full profile", async () => {
    vi.mocked(api).mockResolvedValue({});
    renderProfile();
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    const dialog = within(screen.getByRole("dialog", { name: "Edit candidate profile" }));
    expect(dialog.getByLabelText("Total experience (years)")).toHaveValue(1);
    expect(dialog.getByLabelText("LinkedIn URL")).toHaveValue("https://www.linkedin.com/in/sample-profile/");
    expect(dialog.getByLabelText("Notice period (days)")).toHaveValue(30);
    expect(dialog.getByLabelText("Expected CTC")).toHaveValue(1300);
    for (const [field, value] of [
      ["Full name", "Updated Candidate"],
      ["LinkedIn URL", ""],
      ["Total experience (years)", "2.5"],
      ["Notice period (days)", "0"],
      ["Current CTC", ""],
      ["Skills", "Java\nSQL\nJava"],
      ["Certifications", ""]
    ]) {
      fireEvent.change(dialog.getByLabelText(field), { target: { value } });
    }
    fireEvent.click(dialog.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(api).toHaveBeenCalledOnce());
    const [endpoint, options] = vi.mocked(api).mock.calls[0];
    expect(endpoint).toBe("/api/candidates/11/profile");
    expect(JSON.parse(options.body)).toEqual({
      full_name: "Updated Candidate", linkedin_url: "", experience_years: 2.5, notice_period_days: 0,
      current_ctc: null, skills: ["Java", "SQL"], certifications: []
    });
  });

  it("removes only the selected accessible requisition link", async () => {
    vi.mocked(api).mockResolvedValue({});
    render(<Candidates data={{ candidates: [candidate] }} role="Recruiter" onCandidateChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Applications" }));
    const application = screen.getByText("REQ-32 · Engineer").closest("li");
    const restricted = screen.getByText("REQ-33 · Restricted role").closest("li");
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
    render(<Candidates data={{ candidates: [candidate] }} role="Recruiter" onCandidateChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Applications" }));
    const application = screen.getByText("REQ-32 · Engineer").closest("li");
    fireEvent.click(within(application).getByRole("button", { name: "Manage application" }));
    fireEvent.change(await within(application).findByLabelText("Next recruitment step"), { target: { value: "ai_call" } });
    fireEvent.click(within(application).getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("AI phone screening queued.")).toBeVisible();
    expect(api).toHaveBeenCalledWith("/api/ai-insights/interview-calls/queue", {
      method: "POST", body: JSON.stringify({ application_id: 22, call_type: "phone_screen", minutes_from_now: 30 })
    });
  });

  it("attaches an approved requisition directly from the directory card", async () => {
    const unassigned = { ...candidate, applications: [] };
    const attach = vi.fn();
    const refresh = vi.fn();
    render(<Candidates data={{ candidates: [unassigned] }} role="Recruiter" onAttachCandidate={attach}
      onCandidateChanged={refresh} requisitions={[
        { id: 31, status: "Open", req_code: "REQ-31", title: "Analyst" },
        { id: 32, status: "Draft", req_code: "REQ-32", title: "Engineer" }
      ]} />);
    fireEvent.click(screen.getByRole("button", { name: "Attach requisition" }));
    const select = screen.getByLabelText("Requisition");
    expect(within(select).getByRole("option", { name: /REQ-31/ })).toBeVisible();
    expect(within(select).queryByRole("option", { name: /REQ-32/ })).toBeNull();
    fireEvent.change(select, { target: { value: "31" } });
    fireEvent.click(screen.getByRole("button", { name: "Attach candidate" }));
    expect(await screen.findByText("Candidate attached to the requisition.")).toBeVisible();
    expect(attach).toHaveBeenCalledWith(unassigned, 31);
    expect(refresh).toHaveBeenCalledWith(candidate.id, undefined);
  });

  it("keeps operational application controls on the directory and history on archived profiles", () => {
    const profile = renderProfile();
    expect(screen.queryByRole("heading", { name: "Applications", exact: true })).toBeNull();
    expect(screen.queryByRole("button", { name: "Attach requisition" })).toBeNull();
    profile.unmount();
    renderProfile({ data: { type: "candidate", record: { ...candidate, directory_archived_at: "2026-12-10T10:20:00Z" } }, role: "Admin" });
    expect(screen.getByRole("heading", { name: "Application history" })).toBeVisible();
    expect(screen.getByText("REQ-31 - Analyst")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Manage application" })).toBeNull();
  });

  it("lets an administrator find and restore a candidate from the archive", async () => {
    const archived = { ...candidate, directory_archived_at: "2026-12-10T10:20:00Z" };
    const pagination = { offset: 0, limit: 25, has_more: false };
    let isArchived = true;
    vi.mocked(api).mockImplementation(async (path, options) => {
      if (options?.method === "PATCH") {
        isArchived = false;
        return { id: candidate.id, directory_archived_at: null };
      }
      return { candidates: isArchived ? [archived] : [], pagination };
    });
    const refresh = vi.fn();
    render(<Candidates data={{ candidates: [] }} role="Admin" onCandidateCreated={refresh} />);
    fireEvent.click(screen.getByRole("button", { name: "Archived candidates" }));
    expect(await screen.findByText(candidate.full_name)).toBeVisible();
    fireEvent.change(screen.getByLabelText("Search archived candidates"), { target: { value: "Sample Candidate" } });
    fireEvent.click(screen.getByRole("button", { name: "Search", exact: true }));
    await waitFor(() => expect(api).toHaveBeenCalledWith("/api/candidates/archived?q=Sample+Candidate&offset=0"));
    fireEvent.click(await screen.findByRole("button", { name: "Restore to directory" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Restore profile" }));
    expect(await screen.findByText("No archived candidates match your search.")).toBeVisible();
    expect(api).toHaveBeenCalledWith("/api/candidates/11/directory-status", {
      method: "PATCH", body: JSON.stringify({ archived: false })
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("archives through the candidate profile without changing its application", async () => {
    vi.mocked(api).mockResolvedValue({});
    renderProfile({ role: "Admin" });
    fireEvent.click(screen.getByRole("button", { name: "Archive from directory" }));
    const dialog = screen.getByRole("dialog", { name: "Archive candidate profile" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Archive profile" }));
    expect(await screen.findByText("Candidate archived from the directory.")).toBeVisible();
    expect(api).toHaveBeenCalledExactlyOnceWith("/api/candidates/11/directory-status", {
      method: "PATCH", body: JSON.stringify({ archived: true })
    });
  });

  it("filters available profiles and adds the selected result directly", async () => {
    const option = {
      id: 5, full_name: "Discoverable Candidate", source: "Referral", notice_period_days: 0, fit_score: 85,
      required_match: { matched: ["Java"], missing: [] }, preferred_match: { matched: [], missing: ["Oracle"] }
    };
    vi.mocked(api).mockResolvedValue({ candidates: [option], sources: ["Referral"], total: 1, matching_basis: "structured" });
    const attach = vi.fn().mockResolvedValue(true);
    render(<CandidateAttachPanel detail={{ id: 31, status: "Open" }} onAttach={attach} />);
    await screen.findByRole("button", { name: "Add Discoverable Candidate to requisition" });
    expect(screen.getByText("85% JD match")).toBeVisible();
    expect(screen.getByText("Required · Java")).toBeVisible();
    expect(screen.getByText("Preferred · Oracle")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Search profiles"), { target: { value: "Cloud" } });
    fireEvent.change(screen.getByLabelText("Source"), { target: { value: "Referral" } });
    fireEvent.change(screen.getByLabelText("Minimum fit"), { target: { value: "70" } });
    fireEvent.change(screen.getByLabelText("Notice period"), { target: { value: "0" } });
    await waitFor(() => expect(api).toHaveBeenCalledWith("/api/requisitions/31/candidate-options?q=Cloud&source=Referral&min_fit=70&max_notice=0"));
    fireEvent.click(await screen.findByRole("button", { name: "Add Discoverable Candidate to requisition" }));
    expect(attach).toHaveBeenCalledWith(option);
  });

  it("removes a selected CV and shows individual import outcomes after switching tabs", async () => {
    vi.mocked(api).mockResolvedValue({ candidates: [] });
    vi.mocked(apiForm).mockResolvedValue({ status: "imported", candidate_name: "Alex Candidate" });
    const refresh = vi.fn();
    render(<CandidateAttachPanel detail={{ id: 31, status: "Open" }} onImported={refresh} />);
    fireEvent.click(screen.getByRole("button", { name: "Import Candidates", exact: true }));
    const retained = new File(["resume"], "alex.pdf", { type: "application/pdf" });
    const removed = new File(["other"], "remove-me.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    fireEvent.change(screen.getByLabelText("Add CV files"), { target: { files: [retained, removed] } });
    expect(screen.getByText("remove-me.docx")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Remove remove-me.docx from upload selection" }));
    expect(screen.queryByText("remove-me.docx")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Import 1 CV" }));
    expect(await screen.findByText("Alex Candidate · Recruiter upload · 1 KB")).toBeVisible();
    expect(apiForm).toHaveBeenCalledTimes(1);
    const [endpoint, form] = vi.mocked(apiForm).mock.calls[0];
    expect(endpoint).toBe("/api/requisitions/31/sourcing-resumes");
    expect(form.get("resume").name).toBe("alex.pdf");
    expect(refresh).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Search CV Bank" }));
    fireEvent.click(screen.getByRole("button", { name: "Import Candidates", exact: true }));
    expect(screen.getByText("Alex Candidate · Recruiter upload · 1 KB")).toBeVisible();
  });

  it("opens the selected external provider and uses its source for new profiles and CV imports", async () => {
    vi.mocked(api).mockResolvedValue({ candidates: [] });
    const create = vi.fn().mockResolvedValue(true);
    render(<CandidateAttachPanel detail={{ id: 31, status: "Open", title: "Software Engineer", required_skills: ["JavaScript"] }} onCreateCandidate={create} />);
    fireEvent.click(screen.getByRole("button", { name: "External Channels" }));
    fireEvent.change(screen.getByLabelText("Recruiting channel"), { target: { value: "1" } });
    expect(screen.getByRole("link", { name: "Open Naukri" })).toHaveAttribute("target", "_blank");
    expect(screen.getByLabelText("JD search keywords")).toHaveValue("Software Engineer, JavaScript");
    fireEvent.click(screen.getByRole("button", { name: "Add sourced candidate" }));
    const drawer = screen.getByRole("dialog", { name: "Add Candidate Profile" });
    expect(within(drawer).getByLabelText("Source")).toHaveValue("Naukri");
    expect(within(drawer).getByLabelText("Skills", { exact: true })).toHaveValue("");
    fireEvent.change(within(drawer).getByLabelText("Full Name *"), { target: { value: "Alex Candidate" } });
    fireEvent.change(within(drawer).getByLabelText("Email *"), { target: { value: "alex@example.test" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Add Profile" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ source: "Naukri", full_name: "Alex Candidate" })));
    fireEvent.click(screen.getByRole("button", { name: "Import CVs", exact: true }));
    expect(screen.getByLabelText("Import source")).toHaveValue("Naukri");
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
