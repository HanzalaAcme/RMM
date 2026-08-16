import express from "express";

export function createPipelineRouter({ requireStaff, requireRole, pipelineRows, roleFromReq, STAGES }) {
  const router = express.Router();

  router.get("/pipeline", requireStaff, requireRole("Admin", "TA Lead", "Divisional Manager", "Sales - Business Development Manager", "Recruiter", "Hiring Manager", "Interviewer"), (req, res) => {
    const filters = {
      stage: typeof req.query.stage === "string" ? req.query.stage : "All",
      source: typeof req.query.source === "string" ? req.query.source : "All",
      minScore: Number(req.query.minScore || 0)
    };
    const columns = pipelineRows(roleFromReq(req))
      .map((column) => ({
        ...column,
        cards: column.cards.filter((card) => {
          const stageOk = !filters.stage || filters.stage === "All" || column.stage === filters.stage;
          const sourceOk = !filters.source || filters.source === "All" || card.source === filters.source;
          const scoreOk = Number(card.score || 0) >= filters.minScore;
          return stageOk && sourceOk && scoreOk;
        })
      }));
    res.json({
      columns,
      stage_order: STAGES,
      filters,
      automation_policy: {
        state_machine_owned_by_backend: true,
        ai_fit_requires_explanation: true,
        recruiter_override_captured: true
      }
    });
  });

  return router;
}
