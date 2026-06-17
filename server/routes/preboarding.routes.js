import express from "express";

export function createPreboardingRouter({ requireStaff, preboardingRows, roleFromReq }) {
  const router = express.Router();

  router.get("/preboarding", requireStaff, (req, res) => {
    res.json({
      tasks: preboardingRows(roleFromReq(req)),
      onboarding_policy: {
        categories: ["Background", "Medical", "Visa", "IT", "Payroll"],
        owner_matrix: ["HR", "PRO", "IT", "Finance", "Vendor"]
      }
    });
  });

  return router;
}
