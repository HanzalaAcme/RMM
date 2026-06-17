import crypto from "node:crypto";

export function payloadHash(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value || {})).digest("hex");
}

export function createIdempotencyMiddleware({ lookup, store }) {
  return (req, res, next) => {
    if (!["POST", "PUT", "PATCH"].includes(req.method) || req.path.startsWith("/api/auth/")) return next();
    const key = req.header("idempotency-key");
    if (!key) return next();
    const hash = payloadHash(req.body);
    const existing = lookup(key);
    if (existing?.payload_hash && existing.payload_hash !== hash) {
      return res.status(409).json({ success: false, error: { code: "IDEMPOTENCY_PAYLOAD_MISMATCH", message: "Idempotency key payload mismatch" }, correlation_id: req.correlationId });
    }
    if (existing) return res.status(200).json({ idempotent_replay: true, response_ref: existing.response_ref });
    store({ key, payload_hash: hash, req });
    next();
  };
}
