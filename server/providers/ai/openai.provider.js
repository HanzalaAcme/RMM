import OpenAI from "openai";
import { openAiConfig } from "../../ai/openai-config.js";
import { getPrompt } from "../../ai/prompt-registry.service.js";
import { redactForAi } from "../../ai/pii-redaction.service.js";
import { recommendationExplanationSchema, zodJsonSchema } from "../../ai/openai-schemas.js";
import { MockOpenAiProvider } from "./mock-openai.provider.js";

function extractOutputText(response) {
  if (response.output_text) return response.output_text;
  const content = response.output?.flatMap((item) => item.content || []) || [];
  const text = content.find((item) => item.type === "output_text" || item.text)?.text;
  return text || "{}";
}

export class OpenAiProvider {
  constructor({ env = process.env, client = null } = {}) {
    this.config = openAiConfig(env);
    this.client = client || new OpenAI({
      apiKey: this.config.apiKey,
      project: this.config.projectId,
      organization: this.config.organizationId,
      timeout: this.config.timeoutMs
    });
    this.mode = "openai";
  }

  async recommendationExplanation({ payload }) {
    const prompt = getPrompt("recommendationExplanation");
    const safePayload = redactForAi(payload);
    const response = await this.client.responses.create({
      model: this.config.fastModel,
      store: false,
      input: [
        { role: "system", content: prompt.system },
        { role: "user", content: JSON.stringify(safePayload) }
      ],
      text: {
        format: zodJsonSchema("rmm_recommendation_explanation", recommendationExplanationSchema)
      }
    });
    const parsed = recommendationExplanationSchema.parse(JSON.parse(extractOutputText(response)));
    return {
      used: true,
      model: this.config.fastModel,
      promptVersion: prompt.version,
      requestId: response.id || null,
      usage: response.usage || {},
      explanation: parsed
    };
  }
}

export function createOpenAiProvider({ env = process.env, client = null } = {}) {
  const config = openAiConfig(env);
  if (!config.configured) return new MockOpenAiProvider({ reason: config.enabled ? "openai_api_key_missing" : "openai_disabled" });
  return new OpenAiProvider({ env, client });
}
