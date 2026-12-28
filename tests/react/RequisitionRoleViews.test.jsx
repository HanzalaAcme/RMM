import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import RequisitionsModule from "../../src/modules/Requisitions/index.jsx";

const records = [
  { id: 1, req_code: "REQ-1", title: "Pending engineer", status: "Pending Approval", pending_approvals: 1 },
  { id: 2, req_code: "REQ-2", title: "Assigned engineer", status: "Accepted", service_assignment: { status: "Accepted" } },
  { id: 3, req_code: "REQ-3", title: "Open engineer", status: "Open", sla_health: "At Risk" }
];

function Workbench({ role, onNavigate, requisitions = records }) {
  const [filter, setFilter] = useState("All");
  return <RequisitionsModule bootstrap={{ requisitions }} role={role} filter={filter} setFilter={setFilter} setSelectedId={vi.fn()} onNavigate={onNavigate} />;
}

afterEach(cleanup);

describe("staff requisition workbench", () => {
  it.each([
    ["Admin", true],
    ["Divisional Manager", true],
    ["Sales - Business Development Manager", true],
    ["Recruiter", false]
  ])("uses the same workbench for %s while respecting approval permissions", (role, canApprove) => {
    const navigate = vi.fn();
    render(<Workbench role={role} onNavigate={navigate} />);

    expect(screen.getByRole("heading", { name: "Requisition Management" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "All requisitions" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(Boolean(within(list).queryByRole("button", { name: "Approve step" }))).toBe(canApprove);
    expect(Boolean(within(list).queryByRole("button", { name: "Send back" }))).toBe(canApprove);

    fireEvent.click(within(list).getByRole("link", { name: /Assigned engineer/ }));
    expect(navigate).toHaveBeenCalledWith("/app/requisitions/2");

    fireEvent.click(screen.getByRole("button", { name: /At risk/ }));
    const atRisk = screen.getByRole("list", { name: "At-risk requisitions" });
    expect(within(atRisk).getAllByRole("listitem")).toHaveLength(1);
    expect(within(atRisk).getByText("Open engineer")).toBeInTheDocument();
  });

  it("keeps the same filters visible when the current role has no records", () => {
    render(<Workbench role="Recruiter" requisitions={[]} />);
    expect(screen.getByRole("button", { name: "All requisitions 0" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("No requisitions are available in your workspace.")).toBeInTheDocument();
  });
});
