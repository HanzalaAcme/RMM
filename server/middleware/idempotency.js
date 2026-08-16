import crypto from "node:crypto";

export function payloadHash(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value || {})).digest("hex");
}

export function createIdempotencyMiddleware({ lookup, store }) {
  return (req, res, next) => {
    if (!["POST", "PUT", "PATCH"].includes(req.method) || req.path.startsWith("/api/auth/")) return next();
    const key = req.header("idempotency-key");
    if (!key) return next();
    if (key.length > 200) {
      return res.status(400).json({ success: false, error: { code: "IDEMPOTENCY_KEY_INVALID", message: "Idempotency key must be 200 characters or fewer" }, correlation_id: req.correlationId });
    }
    const scopedKey = crypto.createHash("sha256").update([
      req.tenantId,
      req.auth?.user_id || req.auth?.candidate_id || "anonymous",
      req.method,
      req.baseUrl || "",
      req.path,
      key
    ].join(":")).digest("hex");
    const hash = payloadHash(req.body);
    const existing = lookup(scopedKey);
    if (existing?.payload_hash && existing.payload_hash !== hash) {
      return res.status(409).json({ success: false, error: { code: "IDEMPOTENCY_PAYLOAD_MISMATCH", message: "Idempotency key payload mismatch" }, correlation_id: req.correlationId });
    }
    if (existing?.status === "in_progress") {
      return res.status(409).json({ success: false, error: { code: "IDEMPOTENCY_IN_PROGRESS", message: "A request with this idempotency key is still in progress" }, correlation_id: req.correlationId });
    }
    if (existing) return res.status(200).json({ idempotent_replay: true, response_ref: existing.response_ref });
    store({ key: scopedKey, payload_hash: hash, req });
    next();
  };
}
