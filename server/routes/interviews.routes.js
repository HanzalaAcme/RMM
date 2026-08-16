import express from "express";

export function createInterviewsRouter({ requireStaff, interviewRows, roleFromReq }) {
  const router = express.Router();

  router.get("/interviews", requireStaff, (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const interviews = interviewRows(roleFromReq(req), { limit, offset });
    res.json({
      interviews,
      pagination: { limit, offset, has_more: interviews.length === limit },
      scheduling_policy: {
        provider: "Internal planner / EventBridge-ready scheduler",
        meeting_mode: "Online",
        feedback_due_hours: 24
      }
    });
  });

  return router;
}
