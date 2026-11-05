const numericFields = [
  "skills_match",
  "experience_fit",
  "assessment_score",
  "profile_quality",
  "semantic_match",
  "resume_recency",
  "budget_penalty"
];

export function rankingFeaturePayload(features = {}) {
  return {
    schema: "acme.rmm.candidate-ranking.v1",
    features: Object.fromEntries(numericFields.map((name) => {
      const value = Number(features[name]);
      return [name, Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0];
    }))
  };
}

export async function scoreWithSageMaker({ provider, features, baselineScore, hardFailures = [] }) {
  const fallback = { score: baselineScore, source: "deterministic", modelVersion: null, errorCode: null };
  if (!provider?.config?.configured) return fallback;
  try {
    const response = await provider.score(rankingFeaturePayload(features));
    const value = response?.result?.score;
    const rawScore = Number(value);
    if (value === null || value === undefined || value === "" || !Number.isFinite(rawScore) || rawScore < 0 || rawScore > 100) {
      return { ...fallback, errorCode: "SAGEMAKER_INVALID_SCORE" };
    }
    return {
      score: hardFailures.length ? Math.min(49, Math.round(rawScore)) : Math.round(rawScore),
      source: "sagemaker",
      modelVersion: String(response?.result?.model_version || "unreported").slice(0, 100),
      requestId: response.requestId || null,
      errorCode: null
    };
  } catch (error) {
    return { ...fallback, errorCode: String(error?.code || "SAGEMAKER_INFERENCE_FAILED").slice(0, 80) };
  }
}
