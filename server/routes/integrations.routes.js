import express from "express";

export function createIntegrationsRouter({
  all,
  parseJson,
  tenantId,
  requireStaff,
  requireAdmin,
  integrationRuntimeStatus,
  providerReadiness,
  testNeonConnection,
  testTwilioConnection,
  providerCallLog,
  nowIso
}) {
  const router = express.Router();

  router.get("/admin/integrations/readiness", requireStaff, requireAdmin, (_req, res) => {
    const providers = providerReadiness({ tenantId: tenantId() });
    res.json({
      tenant_id: tenantId(),
      generated_at: nowIso(),
      providers,
      summary: {
        total: providers.length,
        production_configured: providers.filter((provider) => provider.mode === "production").length,
        local_available: providers.filter((provider) => provider.mode === "local").length,
        feature_disabled: providers.filter((provider) => provider.status === "feature_disabled").length,
        credential_required: providers.filter((provider) => provider.status === "credential_required").length
      }
    });
  });

  router.get("/integrations", requireStaff, (req, res) => {
    res.json({
      providers: all("SELECT * FROM integration_providers WHERE tenant_id = ? ORDER BY priority, category, provider_name", tenantId()),
      readiness: req.auth?.role === "Admin" ? providerReadiness({ tenantId: tenantId() }) : [],
      flags: all("SELECT flag_name, enabled, targeting_json FROM feature_flags WHERE tenant_id = ? ORDER BY flag_name", tenantId()).map((flag) => ({
        ...flag,
        targeting: parseJson(flag.targeting_json, {})
      })),
      call_logs: all("SELECT * FROM provider_call_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT 25", tenantId()),
      runtime: integrationRuntimeStatus()
    });
  });

  router.post("/integrations/neon/test", requireStaff, requireAdmin, async (req, res) => {
    const started = Date.now();
    try {
      const result = await testNeonConnection();
      providerCallLog(req, {
        provider_key: "neon-postgres",
        operation: "connection.test",
        status: result.connected ? "connected" : "skipped",
        latency_ms: result.latency_ms || Date.now() - started
      });
      res.json(result);
    } catch (error) {
      providerCallLog(req, {
        provider_key: "neon-postgres",
        operation: "connection.test",
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.code || error.message?.slice(0, 80) || "neon_failed"
      });
      res.status(502).json({ connected: false, error: "Neon connection failed" });
    }
  });

  router.post("/integrations/twilio/test", requireStaff, requireAdmin, async (req, res) => {
    const started = Date.now();
    try {
      const result = await testTwilioConnection();
      providerCallLog(req, {
        provider_key: "twilio",
        operation: "connection.test",
        status: result.connected ? "connected" : "skipped",
        latency_ms: result.latency_ms || Date.now() - started,
        error_code: result.connected ? null : result.reason || result.error || null
      });
      res.status(result.connected || result.skipped ? 200 : 502).json(result);
    } catch (error) {
      providerCallLog(req, {
        provider_key: "twilio",
        operation: "connection.test",
        status: "failed",
        latency_ms: Date.now() - started,
        error_code: error.code || error.message?.slice(0, 80) || "twilio_failed"
      });
      res.status(502).json({ connected: false, error: "Twilio connection failed" });
    }
  });

  return router;
}
