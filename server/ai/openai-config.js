function envValue(env, name) {
  return String(env?.[name] || "").trim().replace(/^['"]|['"]$/g, "");
}

function hasUsableValue(env, name) {
  const value = envValue(env, name);
  return Boolean(value) && !/^(replace-with|your_|change-me)/i.test(value);
}

export function openAiConfig(env = process.env) {
  const awsNativeOnly = envValue(env, "RMM_AWS_NATIVE_ONLY") === "true";
  const enabled = !awsNativeOnly && (envValue(env, "OPENAI_ENABLED") === "true" || hasUsableValue(env, "OPENAI_API_KEY"));
  return {
    enabled,
    configured: enabled && hasUsableValue(env, "OPENAI_API_KEY"),
    apiKey: envValue(env, "OPENAI_API_KEY"),
    projectId: envValue(env, "OPENAI_PROJECT_ID") || undefined,
    organizationId: envValue(env, "OPENAI_ORGANIZATION_ID") || undefined,
    primaryModel: envValue(env, "OPENAI_PRIMARY_MODEL") || envValue(env, "OPENAI_MODEL") || "gpt-4o-mini",
    fastModel: envValue(env, "OPENAI_FAST_MODEL") || envValue(env, "OPENAI_MODEL") || "gpt-4o-mini",
    embeddingModel: envValue(env, "OPENAI_EMBEDDING_MODEL") || "text-embedding-3-small",
    timeoutMs: Number(envValue(env, "OPENAI_TIMEOUT_MS") || 20000),
    store: false
  };
}
