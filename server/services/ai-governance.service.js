export const PROTECTED_FEATURES_EXCLUDED = ["gender", "religion", "marital_status", "photo", "age", "nationality_sensitive"];

export class AiGovernanceService {
  summarizeInput(features = {}) {
    return Object.fromEntries(Object.entries(features).filter(([key]) => !PROTECTED_FEATURES_EXCLUDED.includes(key)));
  }

  createGovernanceEvent({ entityType, entityId, modelName, modelVersion, scoringConfigVersion, inputFeatures, output, overrideReason = null }) {
    return {
      entityType,
      entityId,
      modelName,
      modelVersion,
      scoringConfigVersion,
      inputFeatureSummary: this.summarizeInput(inputFeatures),
      output,
      protectedFeaturesExcluded: PROTECTED_FEATURES_EXCLUDED,
      overrideReason,
      automaticRejection: false
    };
  }
}
