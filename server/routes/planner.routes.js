import express from "express";
import { plannerPermission, plannerPermissionsForRole } from "./planner-permissions.js";

export function createPlannerRouter({ requireStaff, roleFromReq, plannerTimelineService }) {
  const router = express.Router();
  const canRead = plannerPermission(roleFromReq, "planner.read");

  router.get("/planner", requireStaff, canRead, (req, res) => {
    const data = plannerTimelineService.planner(req, req.query || {});
    res.json({ ...data, permissions: plannerPermissionsForRole(roleFromReq(req)) });
  });

  router.get("/planner/timeline", requireStaff, canRead, (req, res) => {
    res.json(plannerTimelineService.timeline(req.query || {}));
  });

  router.get("/planner/summary", requireStaff, canRead, (req, res) => {
    res.json({ summary: plannerTimelineService.summary(req) });
  });

  return router;
}
