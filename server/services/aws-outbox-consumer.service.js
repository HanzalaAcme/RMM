import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { EventBridgeClient, PutEventsCommand } from "@aws-sdk/client-eventbridge";

const PLACEHOLDER = /(replace-with|your_|change-me)/i;

function configured(value) {
  return Boolean(value) && !PLACEHOLDER.test(String(value));
}

function outboxDetail(message) {
  if (message?.schema !== "acme.rmm.outbox.v1" || !message.dispatch_key || !message.event_type || !message.event_id) {
    throw new Error("Unsupported or incomplete outbox event envelope");
  }
  // EventBridge carries identifiers only; operational payload remains in PostgreSQL.
  return {
    schema: message.schema,
    event_id: message.event_id,
    dispatch_key: message.dispatch_key,
    aggregate_type: message.aggregate_type || "unknown",
    aggregate_id: message.aggregate_id ?? null,
    event_type: message.event_type,
    created_at: message.created_at || null
  };
}

export function createAwsOutboxConsumer({ env = process.env, sqsClient = null, eventBridgeClient = null } = {}) {
  const region = env.AWS_REGION;
  const queueUrl = env.SQS_OUTBOX_QUEUE_URL;
  const busName = env.EVENTBRIDGE_BUS_NAME;
  if (![region, queueUrl, busName].every(configured)) return null;
  const sqs = sqsClient || new SQSClient({ region });
  const eventBridge = eventBridgeClient || new EventBridgeClient({ region });

  return {
    async drain({ limit = 10 } = {}) {
      const maxMessages = Math.max(1, Math.min(10, Number(limit) || 10));
      const response = await sqs.send(new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: maxMessages,
        WaitTimeSeconds: 0,
        MessageSystemAttributeNames: ["ApproximateReceiveCount"]
      }));
      const summary = { received: 0, forwarded: 0, failed: 0 };
      for (const item of response.Messages || []) {
        summary.received += 1;
        try {
          const detail = outboxDetail(JSON.parse(item.Body || ""));
          const published = await eventBridge.send(new PutEventsCommand({ Entries: [{
            EventBusName: busName,
            Source: "acme.rmm",
            DetailType: detail.event_type,
            Detail: JSON.stringify(detail)
          }] }));
          if (published.FailedEntryCount || published.Entries?.[0]?.ErrorCode || !published.Entries?.[0]?.EventId) {
            throw new Error("EventBridge did not accept the outbox event");
          }
          await sqs.send(new DeleteMessageCommand({ QueueUrl: queueUrl, ReceiptHandle: item.ReceiptHandle }));
          summary.forwarded += 1;
        } catch {
          // Leave the message on SQS for visibility-timeout retry and eventual DLQ.
          summary.failed += 1;
        }
      }
      return summary;
    }
  };
}
