export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.auth?.role)) {
      return res.status(403).json({ success: false, error: { code: "INSUFFICIENT_ROLE_SCOPE", message: "Insufficient role scope" }, correlation_id: req.correlationId });
    }
    next();
  };
}
