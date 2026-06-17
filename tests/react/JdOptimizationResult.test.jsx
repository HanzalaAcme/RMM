import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import JdOptimizationResult from "../../src/components/AI/JdOptimizationResult.jsx";

const result = {
  provider_mode: "Local AI",
  prompt_version: "rmm-jd-optimizer-v1",
  generated_at: "2026-06-09T08:00:00.000Z",
  original: {
    title: "Old role",
    summary: "Original job summary",
    must_have_skills: ["SQL"]
  },
  optimized: {
    title: "Optimized role",
    summary: "Optimized job summary",
    must_have_skills: ["SQL", "Power BI"],
    clarity_issues: ["Clarify outcomes"],
    bias_risks: ["No high-risk wording detected"],
    missing_information: ["Confirm reporting line"],
    formatting_recommendations: ["Separate must-have skills"],
    localization_note: "Ready for Arabic review"
  }
};

describe("JdOptimizationResult", () => {
  it("renders comparison details and exposes job description actions", () => {
    const handlers = {
      onApply: vi.fn(),
      onSaveVersion: vi.fn(),
      onOpenRequisition: vi.fn(),
      onCopy: vi.fn(),
      onDismiss: vi.fn(),
      onRevert: vi.fn()
    };

    render(
      <JdOptimizationResult
        result={result}
        versions={[{ id: 1, created_at: result.generated_at, provider_mode: "Local AI", created_by_name: "Amina" }]}
        requisitionMode
        selectedRequisition={{ id: 7, req_code: "REQ-7" }}
        formatDate={() => "Jun 9, 2026"}
        {...handlers}
      />
    );

    expect(screen.getByText("Original job summary")).toBeInTheDocument();
    expect(screen.getByText("Optimized job summary")).toBeInTheDocument();
    expect(screen.getByText("Saved JD versions")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /apply optimized content/i }));
    fireEvent.click(screen.getByRole("button", { name: /save job description version/i }));
    fireEvent.click(screen.getByRole("button", { name: /open requisition/i }));

    expect(handlers.onApply).toHaveBeenCalledTimes(1);
    expect(handlers.onSaveVersion).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenRequisition).toHaveBeenCalledTimes(1);
  });
});
