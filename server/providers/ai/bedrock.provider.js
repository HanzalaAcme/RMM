import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { bedrockConfig } from "../../ai/bedrock-config.js";

function extractConverseText(response = {}) {
  return (response.output?.message?.content || [])
    .map((part) => part.text || "")
    .filter(Boolean)
    .join("\n")
    .trim();
}

function stripJsonFence(text = "") {
  return String(text)
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();
}

function guardrailReasonCodes(response = {}) {
  const trace = response.trace?.guardrail;
  if (!trace || typeof trace !== "object") return [];
  const reasons = new Set();
  const visit = (value, path = []) => {
    if (!value || reasons.size >= 20) return;
    if (Array.isArray(value)) return value.forEach((item) => visit(item, path));
    if (typeof value !== "object") {
      if (String(value).toUpperCase().includes("BLOCK")) {
        reasons.add(path.join(".").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 128));
      }
      return;
    }
    for (const [key, child] of Object.entries(value)) visit(child, [...path, key]);
  };
  visit(trace);
  return [...reasons].filter(Boolean);
}

function guardrailEvidence(response, config) {
  if (!config.guardrailId) {
    return { id: null, version: null, action: "not_configured", intervened: false, reasonCodes: [], traceAvailable: false };
  }
  const intervened = response?.stopReason === "guardrail_intervened";
  return {
    id: config.guardrailId,
    version: config.guardrailVersion,
    action: intervened ? "blocked" : "allowed",
    intervened,
    reasonCodes: guardrailReasonCodes(response),
    traceAvailable: Boolean(response?.trace?.guardrail)
  };
}

export class BedrockAiProvider {
  constructor({ env = process.env, client = null } = {}) {
    this.config = bedrockConfig(env);
    this.client = client || new BedrockRuntimeClient({ region: this.config.region });
    this.mode = "bedrock";
  }

  async generateJson({ system, payload }) {
    if (!this.config.configured) {
      const error = new Error("Amazon Bedrock is not configured. Set AI_PROVIDER=bedrock, AWS_REGION and BEDROCK_MODEL_ID.");
      error.code = "BEDROCK_NOT_CONFIGURED";
      throw error;
    }
    const commandInput = {
      modelId: this.config.modelId,
      system: [{ text: system }],
      messages: [
        {
          role: "user",
          content: [{ text: JSON.stringify(payload) }]
        }
      ],
      inferenceConfig: {
        maxTokens: this.config.maxTokens,
        temperature: this.config.temperature
      }
    };
    if (this.config.guardrailId) {
      commandInput.guardrailConfig = {
        guardrailIdentifier: this.config.guardrailId,
        guardrailVersion: this.config.guardrailVersion,
        trace: "enabled"
      };
    }
    let response;
    try {
      response = await this.client.send(new ConverseCommand(commandInput));
    } catch (error) {
      error.guardrail = {
        id: this.config.guardrailId || null,
        version: this.config.guardrailVersion || null,
        action: this.config.guardrailId ? "failed" : "not_configured",
        intervened: false,
        reasonCodes: []
      };
      throw error;
    }
    const output = stripJsonFence(extractConverseText(response));
    const guardrail = guardrailEvidence(response, this.config);
    if (guardrail.intervened) {
      const error = new Error("Amazon Bedrock Guardrails blocked the model response.");
      error.code = "BEDROCK_GUARDRAIL_INTERVENED";
      error.guardrail = guardrail;
      error.requestId = response.$metadata?.requestId || null;
      error.usage = response.usage || {};
      throw error;
    }
    return {
      provider: "bedrock",
      model: this.config.modelId,
      requestId: response.$metadata?.requestId || null,
      usage: response.usage || {},
      guardrail,
      parsed: JSON.parse(output || "{}"),
      raw: output
    };
  }
}

export function createBedrockAiProvider({ env = process.env, client = null } = {}) {
  const config = bedrockConfig(env);
  if (!config.configured) return null;
  return new BedrockAiProvider({ env, client });
}
