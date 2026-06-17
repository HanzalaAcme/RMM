export const OUTBOX_STATUSES = ["pending", "processing", "succeeded", "failed", "dead_lettered"];

export function outboxEvent({ aggregateType, aggregateId, eventType, payload }) {
  return {
    aggregate_type: aggregateType,
    aggregate_id: aggregateId,
    event_type: eventType,
    payload_json: JSON.stringify(payload || {}),
    status: "pending"
  };
}
