import { recommendationExplanationSchema } from "../../ai/openai-schemas.js";

export class MockOpenAiProvider {
  constructor({ reason = "openai_not_configured" } = {}) {
    this.mode = "mock";
    this.model = "deterministic-fallback";
    this.reason = reason;
  }

  async recommendationExplanation({ payload }) {
    const top = [...(payload.factors || [])].sort((a, b) => Number(b.value || 0) - Number(a.value || 0)).slice(0, 3);
    const hardFilters = payload.hard_filters || [];
    const result = {
      summary: hardFilters.length
        ? "The candidate needs recruiter review because one or more mandatory conditions were not evidenced."
        : "The candidate appears suitable for recruiter review based on the strongest deterministic score factors.",
      strengths: top.map((factor) => `${factor.factor.replaceAll("_", " ")} scored ${factor.value}`),
      risks: hardFilters.length ? hardFilters : ["No automatic decision should be made from this score alone."],
      recruiter_next_step: hardFilters.length ? "Review the missing mandatory evidence before progressing." : "Shortlist for human recruiter review if the role owner agrees.",
      confidence: 0.66,
      human_review_required: true
    };
    return {
      used: false,
      reason: this.reason,
      model: this.model,
      promptVersion: "deterministic-fallback-v1",
      explanation: recommendationExplanationSchema.parse(result),
      usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      requestId: null
    };
  }
}
