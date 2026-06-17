export function requireStaff(req, res, next) {
  if (req.auth?.actor_type !== "staff") {
    return res.status(403).json({ success: false, error: { code: "STAFF_ACCESS_REQUIRED", message: "Staff access required" }, correlation_id: req.correlationId });
  }
  next();
}
