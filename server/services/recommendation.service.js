export const DEFAULT_RECOMMENDATION_WEIGHTS = {
  semantic_match: 12,
  required_skill_match: 24,
  nice_to_have_skill_match: 8,
  experience_fit: 14,
  profile_completeness: 8,
  certifications: 5,
  education_fit: 5,
  assessment_scores: 8,
  interview_scores: 6,
  location_match: 4,
  work_authorization: 3,
  notice_period: 2,
  salary_fit: 1
};

export class HybridCandidateRecommendationEngine {
  constructor({ weights = DEFAULT_RECOMMENDATION_WEIGHTS, modelVersion = "hybrid-advisory-v1" } = {}) {
    this.weights = weights;
    this.modelVersion = modelVersion;
  }

  score({ factors }) {
    const breakdown = Object.fromEntries(Object.entries(this.weights).map(([key, weight]) => {
      const value = Number(factors?.[key] ?? 0);
      return [key, { value, weight, contribution: value * (weight / 100) }];
    }));
    const score = Math.round(Object.values(breakdown).reduce((sum, item) => sum + item.contribution, 0));
    return {
      score: Math.max(0, Math.min(100, score)),
      breakdown,
      modelVersion: this.modelVersion,
      humanReviewRequired: true,
      automaticRejection: false
    };
  }
}
