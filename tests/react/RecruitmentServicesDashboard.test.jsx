import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import RecruitmentServicesDashboard from "../../src/modules/recruitment-services/RecruitmentServicesDashboard.jsx";

describe("RecruitmentServicesDashboard", () => {
  it("renders placement finance metrics and records", () => {
    render(
      <RecruitmentServicesDashboard
        section="placement-finance"
        status={{ enabled: true }}
        loading={false}
        error=""
        dashboard={{
          summary: {
            active_clients: 1,
            open_service_requirements: 1,
            active_service_assignments: 1,
            unassigned_service_requirements: 0,
            client_submissions: 1,
            client_shortlists: 1,
            placements_ready_for_billing: 1,
            open_service_invoices: 1,
            collections_overdue: 0,
            service_revenue_collected: 2000
          },
          workstreams: [],
          provider_states: [],
          bridges: ["Internal requisitions"]
        }}
        foundation={{
          clients: [],
          contracts: [],
          requirements: [],
          assignmentQueue: [],
          assignments: [],
          submissions: [],
          placements: [{
            id: 1,
            placement_code: "SVC-PLC-0001",
            candidate_name: "Aisha Finance",
            requirement_title: "Senior Dynamics Consultant",
            joined_on: "2026-07-24",
            status: "Billing Eligible",
            currency: "AED",
            billable_amount: 38000,
            application_stage: "Hired"
          }],
          invoices: [{
            id: 1,
            invoice_number: "SVC-INV-0001",
            status: "Partially Paid",
            currency: "AED",
            total_amount: 5700,
            amount_paid: 2000,
            balance_due: 3700,
            due_date: "2026-08-24"
          }]
        }}
      />
    );

    expect(screen.getByRole("button", { name: "Placement Finance" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Placement, invoice, and collections lifecycle" })).toBeInTheDocument();
    expect(screen.getByText("Aisha Finance")).toBeInTheDocument();
    expect(screen.getByText("SVC-INV-0001")).toBeInTheDocument();
    expect(screen.getByText("Partially Paid")).toBeInTheDocument();
  });
});
