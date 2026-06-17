export function requireAuth({ sessionFromRequest, publicPaths = [] }) {
  return (req, res, next) => {
    if (publicPaths.includes(req.path)) return next();
    const session = sessionFromRequest(req);
    if (!session) return res.status(401).json({ success: false, error: { code: "AUTHENTICATION_REQUIRED", message: "Authentication required" }, correlation_id: req.correlationId });
    req.auth = session;
    req.tenantId = session.tenant_id;
    next();
  };
}
