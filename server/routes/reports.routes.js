import express from "express";

export function createReportsRouter({ requireStaff, reports }) {
  const router = express.Router();

  router.get("/reports", requireStaff, (_req, res) => {
    res.json(reports());
  });

  return router;
}
