import express from "express";
import { z } from "zod";
import { analyzeModuleAi, moduleAiActionContract, moduleAiRegistry, resolveModuleAiAction } from "../services/ai/module-ai.service.js";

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
  plannerSummary,
  recordAiUsage,
  audit
}) {
  const router = express.Router();
  const aiRole = requireRole("Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Recruiter", "Hiring Manager", "Finance", "Interviewer");

  function moduleSnapshot(req) {
    const role = roleFromReq(req);
    const requisitions = requisitionRows().map(requisitionDto);
    return {
      metrics: metrics(),
      planner: plannerSummary(req),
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
    const requestedQuestion = typeof req.body?.question === "string" ? req.body.question.trim().slice(0, 500) : "";
    const resolvedAction = resolveModuleAiAction(moduleKey, actionKey, requestedQuestion);
    if (!resolvedAction) {
      return res.status(422).json({
        error: "Unsupported AI action",
        code: "AI_ACTION_UNSUPPORTED",
        details: { module: moduleKey, action: actionKey, supported_actions: moduleAiRegistry[moduleKey]?.actions || [] }
      });
    }
    const result = analyzeModuleAi({
      moduleKey,
      actionKey: resolvedAction,
      data: moduleSnapshot(req)
    });
    const contract = moduleAiActionContract(moduleKey, resolvedAction);
    recordAiUsage({
      tenantId: tenantId(),
      feature: result.feature,
      entityType: req.body?.entity_type || null,
      entityId: req.body?.entity_id || null,
      model: result.provider_mode,
      promptVersion: result.formula_version,
      status: "completed",
      metadata: {
        requested_action: actionKey,
        resolved_action: resolvedAction,
        confidence: result.confidence,
        severity: result.severity,
        recommendation_count: result.recommendations.length
      }
    });
    audit(req, "AI", 0, result.feature, null, {
      provider_mode: result.provider_mode,
      action_contract: contract,
      severity: result.severity,
      confidence: result.confidence
    });
    res.json({
      ...result,
      requested_question: requestedQuestion || null,
      requested_action: actionKey,
      resolved_action: resolvedAction,
      action_contract: contract,
      data_scope: {
        tenant_scoped: true,
        role: roleFromReq(req),
        generated_at: result.generated_at
      },
      limitations: result.provider_mode === "local"
        ? ["Deterministic local decision support; no external generative model was used.", "Recommendations require human review before workflow changes."]
        : ["Recommendations require human review before workflow changes."]
    });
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
