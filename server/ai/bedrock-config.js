const PLACEHOLDER_PATTERN = /^(replace-with|your_|change-me|todo|sample|example)/i;

function usable(value) {
  const text = String(value || "").trim();
  return Boolean(text) && !PLACEHOLDER_PATTERN.test(text);
}

export function bedrockConfig(env = process.env) {
  const provider = String(env.AI_PROVIDER || env.AI_GENERATION_PROVIDER || "").toLowerCase();
  const enabled = env.BEDROCK_ENABLED === "true" || provider === "bedrock";
  const modelId = env.BEDROCK_MODEL_ID || env.AWS_BEDROCK_MODEL_ID || "";
  const region = env.BEDROCK_REGION || env.AWS_REGION || env.AWS_DEFAULT_REGION || "";
  return {
    enabled,
    configured: enabled && usable(modelId) && usable(region),
    region,
    modelId,
    guardrailId: env.BEDROCK_GUARDRAIL_ID || "",
    guardrailVersion: env.BEDROCK_GUARDRAIL_VERSION || "DRAFT",
    maxTokens: Number(env.BEDROCK_MAX_TOKENS || 1800),
    temperature: Number(env.BEDROCK_TEMPERATURE || 0.1)
  };
}

export function resumeBedrockEnvironment(env = process.env) {
  const modelId = String(env.BEDROCK_RESUME_MODEL_ID || "").trim();
  return modelId ? { ...env, BEDROCK_MODEL_ID: modelId } : env;
}
