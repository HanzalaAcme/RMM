export function normalizeProviderResult({ provider, providerRef, payload = {} }) {
  return {
    provider,
    provider_ref: providerRef || payload.id || payload.event_id,
    status: payload.status || "received",
    score: payload.score ?? null,
    completed_at: payload.completed_at || null,
    normalized: {
      pass_fail: payload.pass_fail || null,
      status: payload.status || "received",
      score: payload.score ?? null
    },
    raw: payload
  };
}
