import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import RecruitmentServicesDashboard from "../../src/modules/recruitment-services/RecruitmentServicesDashboard.jsx";

afterEach(cleanup);

describe("RecruitmentServicesDashboard", () => {
  it("shows a saved commercial-readiness decision as a green completed action", () => {
    render(
      <RecruitmentServicesDashboard
        section="client-accounts"
        role="Divisional Manager"
        status={{ enabled: true }}
        loading={false}
        error=""
        dashboard={{ summary: {}, workstreams: [], provider_states: [], bridges: [] }}
        foundation={{
          clients: [],
          contracts: [{
            id: 2,
            contract_code: "SVC-CON-0002",
            client_name: "DOT NET SOLUTIONS",
            fee_model: "contingency",
            fee_percentage: 10,
            currency: "AED",
            payment_terms_days: 30,
            replacement_days: 60,
            status: "Sent to Client",
            rate_card: { ready: true, source: "client_portal_intake" },
            terms: {
              billing_contact_ready: true,
              sla_ready: true,
              commercially_ready: true
            }
          }],
          requirements: [],
          assignmentQueue: [],
          assignments: [],
          submissions: [],
          placements: [],
          invoices: []
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Open SVC-CON-0002 commercial readiness details" }));
    const sentButton = screen.getByRole("button", { name: "Sent to client" });
    expect(sentButton).toBeDisabled();
    expect(sentButton).toHaveClass("rs-sent-to-client-action");
    const readyButton = screen.getByRole("button", { name: "Commercially ready" });
    expect(readyButton).toHaveAttribute("aria-pressed", "true");
    expect(readyButton).toHaveClass("rs-commercially-ready-action");
  });

  it("shows a controlled readiness notice instead of sending an unready contract", () => {
    render(
      <RecruitmentServicesDashboard
        section="client-accounts"
        role="Divisional Manager"
        status={{ enabled: true }}
        loading={false}
        error=""
        dashboard={{ summary: {}, workstreams: [], provider_states: [], bridges: [] }}
        foundation={{
          clients: [],
          contracts: [{
            id: 125,
            contract_code: "SVC-CON-0125",
            client_name: "DOT NET SOLUTIONS",
            fee_model: "contingency",
            fee_percentage: 10,
            currency: "AED",
            payment_terms_days: 30,
            replacement_days: 60,
            status: "Draft",
            rate_card: { ready: true },
            terms: {
              billing_contact_ready: true,
              sla_ready: true,
              commercially_ready: false
            }
          }],
          requirements: [],
          assignmentQueue: [],
          assignments: [],
          submissions: [],
          placements: [],
          invoices: []
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Open SVC-CON-0125 commercial readiness details" }));
    fireEvent.click(screen.getByRole("button", { name: "Send to client for review" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Contract is not ready.");
  });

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
            requisition_id: 11,
            requisition_code: "REQ-0011",
            application_id: 22,
            candidate_id: 33,
            offer_id: 44,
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
    expect(screen.getAllByText("Aisha Finance").length).toBeGreaterThan(0);
    expect(screen.getByText("SVC-INV-0001")).toBeInTheDocument();
    expect(screen.getByText("Partially Paid")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Requisition REQ-0011/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Candidate Aisha Finance/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Application Hired/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Offer Offer #44/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pre-boarding 2026-07-24/i })).toBeInTheDocument();
  });

  it("renders client submission handoffs into internal recruitment records", () => {
    render(
      <RecruitmentServicesDashboard
        section="client-submissions"
        status={{ enabled: true }}
        loading={false}
        error=""
        dashboard={{
          summary: {},
          workstreams: [],
          provider_states: [],
          bridges: []
        }}
        foundation={{
          clients: [],
          contracts: [],
          requirements: [],
          assignmentQueue: [],
          assignments: [],
          submissions: [{
            id: 7,
            title: "Dynamics shortlist",
            submission_code: "SVC-SUB-0007",
            requirement_code: "SVC-REQ-0003",
            requisition_id: 12,
            requisition_code: "REQ-0012",
            candidate_count: 2,
            service_client_name: "Nexa Gulf Industries",
            status: "Client Review"
          }],
          placements: [],
          invoices: []
        }}
      />
    );

    expect(screen.getByRole("heading", { name: "Shortlist and client review workflow" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Requirement SVC-REQ-0003/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pipeline 2 submitted profiles/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Candidates REQ-0012/i })).toBeInTheDocument();
  });

  it("shows Sales the option to return an active assignment to the queue", () => {
    render(
      <RecruitmentServicesDashboard
        section="service-assignments"
        role="Sales - Business Development Manager"
        status={{ enabled: true }}
        loading={false}
        error=""
        dashboard={{ summary: {}, workstreams: [], provider_states: [], bridges: [] }}
        foundation={{
          clients: [],
          contracts: [],
          requirements: [],
          assignmentQueue: [],
          assignments: [{
            id: 19,
            primary_recruiter_id: 44,
            requirement_code: "SVC-REQ-0001",
            requirement_title: "AWS Engineer",
            primary_recruiter_name: "Leila Mansour",
            service_client_name: "DOT NET SOLUTIONS",
            requisition_code: "CLIENT-REQ-0001",
            target_closure_date: "2026-08-06",
            priority: "High",
            status: "Active"
          }, {
            id: 20,
            primary_recruiter_id: 45,
            requirement_code: "SVC-REQ-0002",
            requirement_title: "DM-assigned Research Analyst",
            primary_recruiter_name: "Faisal Al-Karim",
            service_client_name: "DOT NET SOLUTIONS",
            requisition_code: "CLIENT-REQ-0002",
            target_closure_date: "2026-08-10",
            priority: "Medium",
            status: "Active"
          }],
          submissions: [],
          placements: [],
          invoices: []
        }}
        assignmentOptions={[{
          id: 44,
          full_name: "Leila Mansour",
          roles: ["Sales - Business Development Manager"],
          is_current_actor: true
        }, {
          id: 45,
          full_name: "Faisal Al-Karim",
          roles: ["Sales - Business Development Manager"],
          is_current_actor: false
        }]}
        requisitions={[]}
      />
    );

    expect(screen.getByRole("heading", { name: "My active assignments" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move back to queue" })).toBeInTheDocument();
    expect(screen.getByText("DM-assigned Research Analyst")).toBeInTheDocument();
    expect(screen.getByText("DM assigned - view only")).toBeInTheDocument();
  });

  it("shows Divisional Managers assignment ownership without recruiter CV actions", () => {
    render(
      <RecruitmentServicesDashboard
        section="service-assignments"
        role="Divisional Manager"
        status={{ enabled: true }}
        loading={false}
        error=""
        dashboard={{ summary: {}, workstreams: [], provider_states: [], bridges: [] }}
        foundation={{
          clients: [],
          contracts: [],
          requirements: [],
          assignmentQueue: [{
            id: 31,
            requirement_code: "SVC-REQ-0031",
            title: "Finance Manager",
            service_client_name: "DOT NET SOLUTIONS",
            requisition_id: 301,
            requisition_code: "CLIENT-REQ-0031",
            priority: "High",
            status: "Approved for Recruitment"
          }],
          assignments: [{
            id: 21,
            primary_recruiter_id: 55,
            requirement_code: "SVC-REQ-0003",
            requirement_title: "Research Analyst",
            primary_recruiter_name: "Omar Siddiqui",
            service_client_name: "DOT NET SOLUTIONS",
            requisition_code: "CLIENT-REQ-0003",
            target_closure_date: "2026-08-12",
            priority: "High",
            status: "Active"
          }],
          submissions: [],
          placements: [],
          invoices: []
        }}
        assignmentOptions={[{
          id: 55,
          full_name: "Omar Siddiqui",
          roles: ["Recruiter"],
          active_service_assignments: 1
        }, {
          id: 44,
          full_name: "Leila Mansour",
          roles: ["Sales - Business Development Manager"],
          active_service_assignments: 2
        }]}
        requisitions={[{
          id: 301,
          req_code: "CLIENT-REQ-0031",
          role_title: "Finance Manager",
          status: "Open"
        }]}
      />
    );

    expect(screen.getByRole("heading", { name: "Assignment oversight" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Assigned assignments" })).toBeInTheDocument();
    expect(screen.getByText("Assigned to Recruiter: Omar Siddiqui")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Open recruiter workspace/i })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Leila Mansour - Sales (2 active)" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Assign to Sales or Recruiter"), { target: { value: "44" } });
    expect(screen.getByRole("button", { name: "Assign to Sales" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open assignment details for Research Analyst" }));
    expect(screen.getByRole("dialog", { name: "Research Analyst" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Assigned to Recruiter" })).toBeInTheDocument();
    expect(screen.getByText("Read-only delivery ownership and assignment details.")).toBeInTheDocument();
    expect(screen.queryByText("Add CVs to this assignment")).not.toBeInTheDocument();
  });
});
