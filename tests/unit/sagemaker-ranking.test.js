import assert from "node:assert/strict";
import { rankingFeaturePayload, scoreWithSageMaker } from "../../server/services/ai/sagemaker-ranking.service.js";

const payload = rankingFeaturePayload({ skills_match: 85, experience_fit: 120, protected_age: 42 });
assert.deepEqual(Object.keys(payload), ["schema", "features"]);
assert.equal(payload.schema, "acme.rmm.candidate-ranking.v1");
assert.equal(payload.features.skills_match, 85);
assert.equal(payload.features.experience_fit, 100);
assert.equal(JSON.stringify(payload).includes("protected_age"), false);

const provider = {
  config: { configured: true },
  async score(input) {
    assert.equal(input.features.skills_match, 85);
    return { result: { score: 83.8, model_version: "v2" }, requestId: "aws-request-1" };
  }
};
assert.deepEqual(await scoreWithSageMaker({ provider, features: { skills_match: 85 }, baselineScore: 70 }), {
  score: 84, source: "sagemaker", modelVersion: "v2", requestId: "aws-request-1", errorCode: null
});
assert.equal((await scoreWithSageMaker({ provider, features: { skills_match: 85 }, baselineScore: 49, hardFailures: ["policy"] })).score, 49);
assert.deepEqual(await scoreWithSageMaker({ provider: null, baselineScore: 70 }), {
  score: 70, source: "deterministic", modelVersion: null, errorCode: null
});
const invalid = await scoreWithSageMaker({ provider: { config: { configured: true }, score: async () => ({ result: { score: 500 } }) }, baselineScore: 70 });
assert.equal(invalid.score, 70);
assert.equal(invalid.errorCode, "SAGEMAKER_INVALID_SCORE");
assert.equal((await scoreWithSageMaker({ provider: { config: { configured: true }, score: async () => ({ result: { score: null } }) }, baselineScore: 70 })).errorCode, "SAGEMAKER_INVALID_SCORE");
const unavailable = await scoreWithSageMaker({ provider: { config: { configured: true }, score: async () => { throw Object.assign(new Error("down"), { code: "TimeoutError" }); } }, baselineScore: 70 });
assert.equal(unavailable.score, 70);
assert.equal(unavailable.errorCode, "TimeoutError");

console.log("SageMaker ranking contract checks passed");
