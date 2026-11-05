import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ModuleErrorBoundary, { shouldReloadFailedChunk } from "../../src/components/Common/ModuleErrorBoundary.jsx";

function BrokenModule() {
  throw new Error("broken module");
}

function MissingChunk() {
  throw new Error("Failed to fetch dynamically imported module: https://example.test/assets/index-old.js");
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

  it("reloads once for a missing deployment chunk and offers a manual reload", () => {
    window.sessionStorage.clear();
    const reloadPage = vi.fn();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ModuleErrorBoundary moduleKey="analytics" reloadPage={reloadPage}>
        <MissingChunk />
      </ModuleErrorBoundary>
    );
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Reload application" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload application" }));
    expect(reloadPage).toHaveBeenCalledTimes(2);
    const sameChunk = new Error("Failed to fetch dynamically imported module: https://example.test/assets/index-old.js");
    const newChunk = new Error("Failed to fetch dynamically imported module: https://example.test/assets/index-new.js");
    expect(shouldReloadFailedChunk(sameChunk, window.sessionStorage)).toBe(false);
    expect(shouldReloadFailedChunk(newChunk, window.sessionStorage)).toBe(true);
    consoleSpy.mockRestore();
  });
});
