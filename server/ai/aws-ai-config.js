const PLACEHOLDER_PATTERN = /^(replace-with|your_|change-me|todo|sample|example)/i;

function value(env, name) {
  return String(env?.[name] || "").trim();
}

function usable(env, name) {
  const text = value(env, name);
  return Boolean(text) && !PLACEHOLDER_PATTERN.test(text);
}

function enabled(env, name) {
  return value(env, name).toLowerCase() === "true";
}

export function awsAiConfig(env = process.env) {
  const region = value(env, "AWS_REGION") || value(env, "AWS_DEFAULT_REGION") || value(env, "BEDROCK_REGION");
  return {
    region,
    textract: {
      enabled: enabled(env, "TEXTRACT_ENABLED"),
      configured: enabled(env, "TEXTRACT_ENABLED") && usable(env, "AWS_REGION"),
      resumeBucket: usable(env, "TEXTRACT_RESUME_BUCKET") ? value(env, "TEXTRACT_RESUME_BUCKET") : "",
      maxSyncBytes: Number(value(env, "TEXTRACT_MAX_SYNC_BYTES") || 5 * 1024 * 1024)
    },
    comprehend: {
      enabled: enabled(env, "COMPREHEND_ENABLED"),
      configured: enabled(env, "COMPREHEND_ENABLED") && usable(env, "AWS_REGION"),
      languageCode: value(env, "COMPREHEND_LANGUAGE_CODE") || "en"
    },
    transcribe: {
      enabled: enabled(env, "TRANSCRIBE_ENABLED"),
      configured: enabled(env, "TRANSCRIBE_ENABLED") && usable(env, "AWS_REGION") && usable(env, "TRANSCRIBE_OUTPUT_BUCKET"),
      outputBucket: value(env, "TRANSCRIBE_OUTPUT_BUCKET"),
      languageCode: value(env, "TRANSCRIBE_LANGUAGE_CODE") || "en-US"
    },
    knowledgeBase: {
      enabled: enabled(env, "BEDROCK_KNOWLEDGE_BASE_ENABLED"),
      configured: enabled(env, "BEDROCK_KNOWLEDGE_BASE_ENABLED")
        && usable(env, "AWS_REGION")
        && usable(env, "BEDROCK_KNOWLEDGE_BASE_ID"),
      knowledgeBaseId: value(env, "BEDROCK_KNOWLEDGE_BASE_ID"),
      resultCount: Number(value(env, "BEDROCK_KNOWLEDGE_BASE_RESULTS") || 5)
    },
    sagemaker: {
      enabled: enabled(env, "SAGEMAKER_ENABLED"),
      configured: enabled(env, "SAGEMAKER_ENABLED")
        && usable(env, "AWS_REGION")
        && usable(env, "SAGEMAKER_ENDPOINT_NAME"),
      endpointName: value(env, "SAGEMAKER_ENDPOINT_NAME")
    }
  };
}
