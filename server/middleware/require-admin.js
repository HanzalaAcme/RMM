export function requireAdmin(req, res, next) {
  if (req.auth?.role !== "Admin") {
    return res.status(403).json({ success: false, error: { code: "ADMIN_ACCESS_REQUIRED", message: "Admin access required" }, correlation_id: req.correlationId });
  }
  next();
}
