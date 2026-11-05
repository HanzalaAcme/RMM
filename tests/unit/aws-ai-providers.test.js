import assert from "node:assert/strict";
import {
  BedrockKnowledgeBaseProvider,
  ComprehendLanguageProvider,
  SageMakerScoringProvider,
  TextractDocumentProvider,
  TranscribeInterviewProvider
} from "../../server/providers/ai/aws-ai.providers.js";
import { awsAiConfig } from "../../server/ai/aws-ai-config.js";
import { openAiConfig } from "../../server/ai/openai-config.js";
import { BedrockAiProvider } from "../../server/providers/ai/bedrock.provider.js";
import { resumeBedrockEnvironment } from "../../server/ai/bedrock-config.js";

const env = {
  AWS_REGION: "me-central-1",
  TEXTRACT_ENABLED: "true",
  COMPREHEND_ENABLED: "true",
  TRANSCRIBE_ENABLED: "true",
  TRANSCRIBE_OUTPUT_BUCKET: "rmm-private-transcripts",
  BEDROCK_KNOWLEDGE_BASE_ENABLED: "true",
  BEDROCK_KNOWLEDGE_BASE_ID: "KB123456",
  SAGEMAKER_ENABLED: "true",
  SAGEMAKER_ENDPOINT_NAME: "rmm-candidate-ranker"
};

const config = awsAiConfig(env);
assert.equal(resumeBedrockEnvironment({ BEDROCK_MODEL_ID: "claude", BEDROCK_RESUME_MODEL_ID: "nova-pro" }).BEDROCK_MODEL_ID, "nova-pro");
assert.equal(config.textract.configured, true);
assert.equal(config.comprehend.configured, true);
assert.equal(config.transcribe.configured, true);
assert.equal(config.knowledgeBase.configured, true);
assert.equal(config.sagemaker.configured, true);

const textract = new TextractDocumentProvider({
  env,
  client: {
    async send() {
      return {
        Blocks: [
          { BlockType: "WORD", Text: "ignored" },
          { BlockType: "LINE", Text: "Layla Rahman" },
          { BlockType: "LINE", Text: "layla@example.com" }
        ],
        DocumentMetadata: { Pages: 1 },
        $metadata: { requestId: "textract-request" }
      };
    }
  }
});
const textractResult = await textract.extractText({ bytes: Buffer.from("resume") });
assert.equal(textractResult.text, "Layla Rahman\nlayla@example.com");
assert.equal(textractResult.lineCount, 2);

let comprehendCalls = 0;
const comprehend = new ComprehendLanguageProvider({
  env,
  client: {
    async send(command) {
      comprehendCalls += 1;
      const name = command.constructor.name;
      if (name === "DetectDominantLanguageCommand") return { Languages: [{ LanguageCode: "en", Score: 0.99 }] };
      if (name === "DetectKeyPhrasesCommand") return { KeyPhrases: [{ Text: "recruitment operations", Score: 0.96 }] };
      return { Entities: [{ Type: "EMAIL", Score: 0.99, BeginOffset: 0, EndOffset: 17 }] };
    }
  }
});
const comprehendResult = await comprehend.analyze({ text: "layla@example.com recruitment operations" });
assert.equal(comprehendCalls, 3);
assert.equal(comprehendResult.language, "en");
assert.equal(comprehendResult.piiEntities[0].type, "EMAIL");

const transcribe = new TranscribeInterviewProvider({
  env,
  client: { async send() { return { TranscriptionJob: { TranscriptionJobName: "interview-42", TranscriptionJobStatus: "IN_PROGRESS" } }; } }
});
assert.equal((await transcribe.start({ jobName: "interview-42", mediaUri: "s3://bucket/interview.mp3" })).job.TranscriptionJobName, "interview-42");
assert.equal((await transcribe.status("interview-42")).job.TranscriptionJobStatus, "IN_PROGRESS");

const knowledgeBase = new BedrockKnowledgeBaseProvider({
  env,
  client: { async send() { return { retrievalResults: [{ content: { text: "Approved recruitment policy" }, score: 0.91 }], $metadata: { requestId: "kb-request" } }; } }
});
assert.equal((await knowledgeBase.retrieve({ query: "approval policy" })).results[0].score, 0.91);

const sagemaker = new SageMakerScoringProvider({
  env,
  client: { async send() { return { Body: new TextEncoder().encode('{"score":87,"review_required":true}'), $metadata: { requestId: "sm-request" } }; } }
});
assert.deepEqual((await sagemaker.score({ candidate_id: 42 })).result, { score: 87, review_required: true });

const disabled = awsAiConfig({ AWS_REGION: "me-central-1" });
assert.equal(disabled.textract.configured, false);
assert.equal(disabled.sagemaker.configured, false);
assert.equal(openAiConfig({ OPENAI_API_KEY: "sk-test", RMM_AWS_NATIVE_ONLY: "true" }).configured, false);

let bedrockCommand;
const bedrock = new BedrockAiProvider({
  env: {
    AI_PROVIDER: "bedrock",
    AWS_REGION: "me-central-1",
    BEDROCK_MODEL_ID: "anthropic.claude-test",
    BEDROCK_GUARDRAIL_ID: "gr-rmm-production",
    BEDROCK_GUARDRAIL_VERSION: "7"
  },
  client: {
    async send(command) {
      bedrockCommand = command;
      return {
        output: { message: { content: [{ text: '{"safe":true}' }] } },
        stopReason: "end_turn",
        trace: { guardrail: { inputAssessment: { contentPolicy: { action: "NONE" } } } },
        usage: { inputTokens: 10, outputTokens: 3 },
        $metadata: { requestId: "bedrock-request" }
      };
    }
  }
});
const bedrockResult = await bedrock.generateJson({ system: "Return JSON.", payload: { candidate_id: 42 } });
assert.equal(bedrockCommand.input.guardrailConfig.guardrailIdentifier, "gr-rmm-production");
assert.equal(bedrockCommand.input.guardrailConfig.trace, "enabled");
assert.equal(bedrockResult.guardrail.action, "allowed");
assert.equal(bedrockResult.guardrail.traceAvailable, true);

const blockedBedrock = new BedrockAiProvider({
  env: {
    AI_PROVIDER: "bedrock",
    AWS_REGION: "me-central-1",
    BEDROCK_MODEL_ID: "anthropic.claude-test",
    BEDROCK_GUARDRAIL_ID: "gr-rmm-production",
    BEDROCK_GUARDRAIL_VERSION: "7"
  },
  client: {
    async send() {
      return {
        stopReason: "guardrail_intervened",
        trace: { guardrail: { inputAssessment: { sensitiveInformationPolicy: { action: "BLOCKED" } } } },
        $metadata: { requestId: "blocked-request" }
      };
    }
  }
});
await assert.rejects(
  blockedBedrock.generateJson({ system: "Return JSON.", payload: { candidate_id: 42 } }),
  (error) => error.code === "BEDROCK_GUARDRAIL_INTERVENED"
    && error.guardrail.intervened === true
    && error.guardrail.reasonCodes.includes("inputAssessment.sensitiveInformationPolicy.action")
);

console.log("AWS AI provider adapter tests passed.");
