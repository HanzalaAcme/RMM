import express from "express";

export function createOffersRouter({ requireStaff, offerRows, roleFromReq }) {
  const router = express.Router();

  router.get("/offers", requireStaff, (req, res) => {
    res.json({
      offers: offerRows(roleFromReq(req)),
      compensation_policy: {
        variance_requires_finance: true,
        leadership_threshold_percent: 5,
        e_signature_provider: "DocuSign"
      }
    });
  });

  return router;
}
