import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import StructuredAiResult from "../../src/components/AI/StructuredAiResult.jsx";

describe("StructuredAiResult", () => {
  it("renders explainable AI output and selects non-routed actions", async () => {
    const onChange = vi.fn();
    render(
      <StructuredAiResult
        busy={false}
        onNavigate={vi.fn()}
        onChange={onChange}
        result={{
          title: "AI hiring brief",
          answer: "Three requisitions need follow-up.",
          highlights: ["SLA risk in payroll"],
          recommended_actions: ["Review at-risk requisitions before healthy demand"],
          provider_mode: "local",
          formula_version: "rmm-local-v1"
        }}
      />
    );

    expect(screen.getByText("AI hiring brief")).toBeInTheDocument();
    expect(screen.getByText("SLA risk in payroll")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /review at-risk/i }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      selected_action: "Review at-risk requisitions before healthy demand"
    })));
  });

  it("shows routed action results and opens the destination from the result card", async () => {
    const onNavigate = vi.fn();
    const onChange = vi.fn();
    const result = {
      title: "Candidate optimizer",
      answer: "Open the strongest shortlist.",
      recommended_actions: ["Open shortlist"],
      recommendation_objects: [{ label: "Open shortlist", route: "/app/candidates/12" }]
    };
    const actionResult = {
      title: "Shortlist ready",
      summary: "One candidate is ready for review.",
      route: "/app/candidates/12",
      route_label: "Open candidate"
    };
    const { rerender } = render(
      <StructuredAiResult
        busy={false}
        onNavigate={onNavigate}
        onChange={onChange}
        onResolveAction={() => actionResult}
        result={result}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Open shortlist" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      selected_action: "Open shortlist",
      selected_action_result: expect.objectContaining({ route: "/app/candidates/12" })
    })));

    rerender(
      <StructuredAiResult
        busy={false}
        onNavigate={onNavigate}
        onChange={onChange}
        onResolveAction={() => actionResult}
        result={{ ...result, selected_action: "Open shortlist", selected_action_result: actionResult }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Open candidate" }));
    expect(onNavigate).toHaveBeenCalledWith("/app/candidates/12");
  });
});
