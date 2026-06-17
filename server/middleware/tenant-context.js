export function tenantContext(req, res, next) {
  if (!req.tenantId) {
    return res.status(403).json({ success: false, error: { code: "TENANT_CONTEXT_REQUIRED", message: "Valid tenant context is required" }, correlation_id: req.correlationId });
  }
  next();
}
