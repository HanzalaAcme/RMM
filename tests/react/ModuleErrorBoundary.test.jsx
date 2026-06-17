import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ModuleErrorBoundary from "../../src/components/Common/ModuleErrorBoundary.jsx";

function BrokenModule() {
  throw new Error("broken module");
}

describe("ModuleErrorBoundary", () => {
  it("keeps the route usable when a module render fails and resets on module change", () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(
      <ModuleErrorBoundary moduleKey="integrations">
        <BrokenModule />
      </ModuleErrorBoundary>
    );

    expect(screen.getByRole("alert")).toHaveTextContent("integrations could not render");
    fireEvent.click(screen.getByRole("button", { name: /retry module/i }));
    expect(screen.getByRole("alert")).toHaveTextContent("integrations could not render");

    rerender(
      <ModuleErrorBoundary moduleKey="audit">
        <p>Audit module loaded</p>
      </ModuleErrorBoundary>
    );
    expect(screen.getByText("Audit module loaded")).toBeInTheDocument();
    consoleSpy.mockRestore();
  });
});
