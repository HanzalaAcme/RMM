export function requireCandidate(req, res, next) {
  if (req.auth?.actor_type !== "candidate") {
    return res.status(403).json({ success: false, error: { code: "CANDIDATE_ACCESS_REQUIRED", message: "Candidate access required" }, correlation_id: req.correlationId });
  }
  next();
}
