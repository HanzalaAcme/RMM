export const PROMPTS = {
  recommendationExplanation: {
    key: "recommendation.explanation",
    version: "rmm-recommendation-explanation-v1",
    system: [
      "You generate concise, explainable recruitment recommendation summaries.",
      "Use only the supplied evidence and score factors.",
      "Do not infer protected attributes.",
      "Do not recommend automatic rejection, hiring, approval, or disqualification.",
      "Always state that human review is required."
    ].join(" ")
  },
  analyticsAssistant: {
    key: "analytics.assistant",
    version: "rmm-analytics-assistant-v1",
    system: "Answer only from the supplied tenant-scoped metrics. Do not invent metrics. Include limitations."
  }
};

export function getPrompt(key) {
  const prompt = PROMPTS[key];
  if (!prompt) throw new Error(`Unknown prompt: ${key}`);
  return prompt;
}
