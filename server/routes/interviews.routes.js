import express from "express";

export function createInterviewsRouter({ requireStaff, interviewRows, interviewSummary, roleFromReq }) {
  const router = express.Router();

  router.get("/interviews", requireStaff, (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const interviews = interviewRows(roleFromReq(req), { limit, offset });
    res.json({
      interviews,
      ...(offset === 0 ? { summary: interviewSummary(roleFromReq(req)) } : {}),
      pagination: { limit, offset, has_more: interviews.length === limit },
      scheduling_policy: {
        provider: "Internal planner / EventBridge-ready scheduler",
        meeting_mode: "Online",
        feedback_due_hours: 24
      }
    });
  });

  router.get("/interviews/:id", requireStaff, (req, res) => {
    const interviewId = Number(req.params.id);
    if (!Number.isSafeInteger(interviewId) || interviewId < 1) {
      return res.status(404).json({ error: "Interview not found" });
    }
    const [interview] = interviewRows(roleFromReq(req), { interviewId, limit: 1 });
    if (!interview) return res.status(404).json({ error: "Interview not found" });
    res.json({ interview });
  });

  return router;
}
