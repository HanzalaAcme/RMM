import express from "express";
import { z } from "zod";
import { analyzeModuleAi, moduleAiRegistry } from "../services/ai/module-ai.service.js";

export function createAiRouter({
  requireStaff,
  requireRole,
  tenantId,
  roleFromReq,
  requisitionRows,
  requisitionDto,
  candidateRows,
  reports,
  aiInsights,
  pipelineRows,
  interviewRows,
  offerRows,
  preboardingRows,
  agencyRows,
  talentPoolRows,
  jobPostingRows,
  adminSettingsRows,
  integrationRows,
  auditRows,
  auditSummary,
  metrics,
  recordAiUsage,
  audit
}) {
  const router = express.Router();
  const aiRole = requireRole("Admin", "TA Lead", "Recruiter", "Hiring Manager", "Finance", "Interviewer");

  function moduleSnapshot(req) {
    const role = roleFromReq(req);
    const requisitions = requisitionRows().map(requisitionDto);
    return {
      metrics: metrics(),
      requisitions,
      candidates: candidateRows(role),
      reports: reports(),
      aiInsights: aiInsights(),
      pipeline: { columns: pipelineRows(role) },
      interviews: { interviews: interviewRows(role) },
      offers: { offers: offerRows(role) },
      preboarding: { tasks: preboardingRows(role) },
      agencies: { agencies: agencyRows() },
      "talent-pools": talentPoolRows(),
      "job-postings": { postings: jobPostingRows() },
      admin: adminSettingsRows(),
      integrations: integrationRows(req),
      audit: {
        rows: auditRows(req, { limit: 80 }),
        summary: auditSummary(req)
      }
    };
  }

  function runModule(req, res, moduleKey, actionKey) {
    const result = analyzeModuleAi({
      moduleKey,
      actionKey,
      data: moduleSnapshot(req)
    });
    recordAiUsage({
      tenantId: tenantId(),
      feature: result.feature,
      entityType: req.body?.entity_type || null,
      entityId: req.body?.entity_id || null,
      model: result.provider_mode,
      promptVersion: result.formula_version,
      status: "completed",
      metadata: {
        confidence: result.confidence,
        severity: result.severity,
        recommendation_count: result.recommendations.length
      }
    });
    audit(req, "AI", 0, result.feature, null, {
      provider_mode: result.provider_mode,
      severity: result.severity,
      confidence: result.confidence
    });
    res.json(result);
  }

  router.get("/ai/registry", requireStaff, aiRole, (_req, res) => {
    res.json({ provider_mode: "local", formula_version: "local-rmm-ai-v1", modules: moduleAiRegistry });
  });

  router.post("/ai/:moduleKey/:actionKey", requireStaff, aiRole, (req, res) => {
    const params = z.object({
      moduleKey: z.string().min(2),
      actionKey: z.string().min(2)
    }).parse(req.params);
    if (!moduleAiRegistry[params.moduleKey]) {
      return res.status(404).json({ error: "Unknown AI module" });
    }
    runModule(req, res, params.moduleKey, params.actionKey);
  });

  router.post("/ai/requisitions/:id/:actionKey", requireStaff, aiRole, (req, res, next) => {
    const params = z.object({ id: z.coerce.number(), actionKey: z.string().min(2) }).parse(req.params);
    if (params.actionKey === "jd-optimize") return next();
    req.body = { ...(req.body || {}), entity_type: "requisition", entity_id: params.id };
    runModule(req, res, "requisitions", params.actionKey);
  });

  router.post("/ai/candidates/:actionKey", requireStaff, aiRole, (req, res) => {
    runModule(req, res, "candidates", req.params.actionKey);
  });

  router.post("/ai/pipeline/:actionKey", requireStaff, aiRole, (req, res) => {
    runModule(req, res, "pipeline", req.params.actionKey);
  });

  router.post("/ai/interviews/:actionKey", requireStaff, aiRole, (req, res) => {
    runModule(req, res, "interviews", req.params.actionKey);
  });

  router.post("/ai/offers/:actionKey", requireStaff, aiRole, (req, res) => {
    runModule(req, res, "offers", req.params.actionKey);
  });

  router.post("/ai/preboarding/:actionKey", requireStaff, aiRole, (req, res) => {
    runModule(req, res, "preboarding", req.params.actionKey);
  });

  return router;
}
