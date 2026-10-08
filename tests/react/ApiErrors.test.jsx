import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../src/services/api.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("API error presentation", () => {
  it("shows a plain message for a production access error", async () => {
    vi.stubEnv("PROD", true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "ACCESS_DENIED", message: "You do not have access to this action.", details: { route: "/api/private" } }
    }), { status: 403, headers: { "content-type": "application/json" } })));

    await expect(api("/api/private")).rejects.toThrow(/^You do not have access to this action\.$/);
  });

  it("does not expose production server diagnostics", async () => {
    vi.stubEnv("PROD", true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "UNEXPECTED_SERVER_ERROR", message: "Unexpected server error", details: { sql: "internal-query" } }
    }), { status: 500, headers: { "content-type": "application/json" } })));

    await expect(api("/api/bootstrap")).rejects.toThrow(/^Something went wrong\. Please try again shortly\.$/);
  });

  it("does not display raw HTML returned by a production proxy", async () => {
    vi.stubEnv("PROD", true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>upstream failure</html>", {
      status: 502,
      headers: { "content-type": "text/html" }
    })));

    await expect(api("/api/bootstrap")).rejects.toThrow(/^Something went wrong\. Please try again shortly\.$/);
  });

  it("keeps technical context available during local development", async () => {
    vi.stubEnv("PROD", false);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "ACCESS_DENIED", message: "Access denied" }
    }), { status: 403, headers: { "content-type": "application/json" } })));

    await expect(api("/api/private")).rejects.toThrow("Access denied (ACCESS_DENIED) [403 /api/private]");
  });
});
