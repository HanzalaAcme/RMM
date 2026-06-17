import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BriefcaseBusiness } from "lucide-react";
import EmptyModule from "../../src/components/Common/EmptyModule.jsx";
import ModuleHeader from "../../src/components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../src/components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../src/components/Common/StatusPill.jsx";

describe("common display components", () => {
  it("renders module heading, empty state, and status tone", () => {
    render(
      <>
        <ModuleHeader eyebrow="Workspace" title="Recruitment" description="Operational view" />
        <EmptyModule icon={BriefcaseBusiness} title="No records" copy="Create the first record." framed />
        <StatusPill value="At Risk" />
        <OperationalRecordPanel
          title="Candidate detail"
          subtitle="REQ-1"
          status="Active"
          metrics={[{ label: "Score", value: "92" }]}
          sections={[{ title: "Context", rows: [{ label: "Owner", value: "Recruiter" }] }]}
        />
      </>
    );

    expect(screen.getByRole("heading", { name: "Recruitment" })).toBeInTheDocument();
    expect(screen.getByText("Create the first record.")).toBeInTheDocument();
    expect(screen.getByText("At Risk")).toHaveClass("red");
    expect(screen.getByRole("heading", { name: "Candidate detail" })).toBeInTheDocument();
    expect(screen.getByText("Recruiter")).toBeInTheDocument();
  });
});
