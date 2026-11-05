import assert from "node:assert/strict";
import { createAwsOutboxConsumer } from "../../server/services/aws-outbox-consumer.service.js";
import { outboxEventEnvelope } from "../../server/integrations.js";

const env = { AWS_REGION: "eu-west-1", SQS_OUTBOX_QUEUE_URL: "https://sqs.eu-west-1.amazonaws.com/123/rmm", EVENTBRIDGE_BUS_NAME: "rmm-events" };
assert.equal(createAwsOutboxConsumer({ env: { ...env, EVENTBRIDGE_BUS_NAME: "replace-with-bus" } }), null);

const sent = [];
const message = { schema: "acme.rmm.outbox.v1", event_id: 11, dispatch_key: "candidate.11.a", event_type: "candidate.created", aggregate_type: "candidate", aggregate_id: 11, payload: { email: "private@example.com" } };
assert.equal(JSON.stringify(outboxEventEnvelope({ id: 11, dispatch_key: "candidate.11.a", aggregate_type: "candidate", aggregate_id: 11, event_type: "candidate.created", payload: { email: "private@example.com" } })).includes("private@example.com"), false);
const sqs = { async send(command) {
  sent.push(command);
  if (command.constructor.name === "ReceiveMessageCommand") return { Messages: [{ Body: JSON.stringify(message), ReceiptHandle: "receipt" }] };
  return {};
} };
const bridge = { async send(command) {
  sent.push(command);
  return { FailedEntryCount: 0, Entries: [{ EventId: "accepted" }] };
} };
const consumer = createAwsOutboxConsumer({ env, sqsClient: sqs, eventBridgeClient: bridge });
assert.deepEqual(await consumer.drain(), { received: 1, forwarded: 1, failed: 0 });
assert.deepEqual(sent.map((command) => command.constructor.name), ["ReceiveMessageCommand", "PutEventsCommand", "DeleteMessageCommand"]);
assert.equal(JSON.stringify(sent[1].input).includes("private@example.com"), false);

const failed = [];
const failedConsumer = createAwsOutboxConsumer({ env, sqsClient: { async send(command) {
  failed.push(command.constructor.name);
  return { Messages: [{ Body: JSON.stringify(message), ReceiptHandle: "receipt" }] };
} }, eventBridgeClient: { async send() { return { FailedEntryCount: 1, Entries: [{ ErrorCode: "InternalFailure" }] }; } } });
assert.deepEqual(await failedConsumer.drain(), { received: 1, forwarded: 0, failed: 1 });
assert.deepEqual(failed, ["ReceiveMessageCommand"]);

console.log("AWS outbox consumer checks passed");
