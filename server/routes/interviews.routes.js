import express from "express";

export function createInterviewsRouter({ requireStaff, interviewRows, roleFromReq }) {
  const router = express.Router();

  router.get("/interviews", requireStaff, (req, res) => {
    res.json({
      interviews: interviewRows(roleFromReq(req)),
      scheduling_policy: {
        provider: "Microsoft Graph",
        meeting_mode: "Teams",
        feedback_due_hours: 24
      }
    });
  });

  return router;
}
