import assert from "node:assert/strict";
import { VercelBlobDocumentStorageProvider } from "../../server/services/document.service.js";
import { maskCandidateRecord, maskEmail, maskOfferRecord } from "../../server/services/pii-masking.service.js";
import { HybridCandidateRecommendationEngine } from "../../server/services/recommendation.service.js";
import { CandidateRecommendationExplanationService } from "../../server/services/recommendation-explanation.service.js";
import { CandidateDuplicateDetectionService } from "../../server/services/duplicate-fraud.service.js";
import { OfferAcceptanceRiskService } from "../../server/services/offer-risk.service.js";
import { SlaPredictionService } from "../../server/services/sla-prediction.service.js";
import { AiGovernanceService } from "../../server/services/ai-governance.service.js";
import { CandidateFraudRiskService } from "../../server/services/candidate-fraud-risk.service.js";
import { JobBoardPublishingService } from "../../server/services/job-board.service.js";
import { normalizeProviderResult } from "../../server/services/assessment-background.service.js";
import { providerReadiness } from "../../server/services/provider-readiness.service.js";
import { createTwilioNotificationProvider, MockNotificationProvider, sendTwilioMessage, testTwilioConnection, TwilioMessagingProvider, twilioRuntimeStatus } from "../../server/services/notification.service.js";
import { redactForAi } from "../../server/ai/pii-redaction.service.js";
import { createOpenAiProvider } from "../../server/providers/ai/openai.provider.js";
import { candidateEmbeddingText, localVectorMatch } from "../../server/ai/local-vector.service.js";
import { allowedTransitionsFor, validateTransition } from "../../server/services/pipeline-workflow.service.js";
import { analyzeModuleAi, moduleAiRegistry } from "../../server/services/ai/module-ai.service.js";
import { calculateInterviewPriority, INTERVIEW_PRIORITY_FORMULA_VERSION } from "../../server/services/ai/interview-priority.service.js";

const resumeBytes = Buffer.from("%PDF-1.7\nSynthetic resume");
const blobPath = "tenants/test/resume/sample.pdf";
const blobProvider = new VercelBlobDocumentStorageProvider({
  token: "fake-test-token",
  getBlob: async (storagePath, options) => {
    assert.equal(storagePath, blobPath);
    assert.deepEqual(options, { token: "fake-test-token", access: "private" });
    return { statusCode: 200, stream: new Response(resumeBytes).body, blob: { contentType: "application/pdf", size: resumeBytes.length } };
  }
});
const resumeObject = await blobProvider.getObject({ storagePath: blobPath });
assert.equal(resumeObject.contentType, "application/pdf");
assert.equal(resumeObject.contentLength, resumeBytes.length);
const resumeChunks = [];
for await (const chunk of resumeObject.body) resumeChunks.push(chunk);
assert.deepEqual(Buffer.concat(resumeChunks), resumeBytes);
const missingBlob = new VercelBlobDocumentStorageProvider({ getBlob: async () => null });
await assert.rejects(missingBlob.getObject({ storagePath: blobPath }), { statusCode: 404 });

assert.equal(maskEmail("person@example.com"), "pe***@example.com");
assert.equal(maskCandidateRecord({ email: "person@example.com", expected_ctc: 100 }, "Interviewer").expected_ctc, null);
const staffContactFixture = { email: "person@example.com", phone: "1234567890", resume_blob_id: "private", expected_ctc: 100 };
for (const role of ["Divisional Manager", "Sales - Business Development Manager"]) {
  const record = maskCandidateRecord(staffContactFixture, role);
  assert.equal(record.email, staffContactFixture.email);
  assert.equal(record.phone, staffContactFixture.phone);
  assert.equal(record.resume_blob_id, null);
  assert.equal(record.expected_ctc, null);
  const offer = maskOfferRecord({ candidate_email: record.email, candidate_phone: record.phone, letter_blob_id: "private" }, role);
  assert.equal(offer.candidate_email, record.email);
  assert.equal(offer.candidate_phone, record.phone);
  assert.equal(offer.letter_blob_id, null);
}
assert.equal(maskCandidateRecord(staffContactFixture, "Client").email, "pe***@example.com");
assert.equal(maskCandidateRecord(staffContactFixture, "Client").phone, "123****90");
assert.equal(maskOfferRecord({ candidate_email: "person@example.com", base_amount: 100, allowances: { a: 1 }, benefits: { b: 1 } }, "Interviewer").base_amount, null);

const recommendation = new HybridCandidateRecommendationEngine().score({
  factors: { required_skill_match: 100, semantic_match: 80, experience_fit: 75 }
});
assert.equal(recommendation.automaticRejection, false);
assert.ok(recommendation.score > 0);
assert.ok(recommendation.breakdown.required_skill_match);

const explanation = new CandidateRecommendationExplanationService().explain({
  matchedSkills: ["SQL"],
  missingSkills: ["Arabic"],
  score: 72
});
assert.equal(explanation.matched_skills[0], "SQL");
assert.ok(explanation.recommended_next_step);

const duplicate = new CandidateDuplicateDetectionService().analyze({
  candidate: { id: 1, email_normalized: "same@example.com" },
  existingCandidates: [{ id: 2, email_normalized: "same@example.com" }]
});
assert.equal(duplicate.reviews.length, 1);

const offerRisk = new OfferAcceptanceRiskService().predict({ salaryVariance: 20, noticePeriodDays: 90, engagementScore: 30, expiryDays: 2 });
assert.equal(offerRisk.riskLevel, "high");

const slaRisk = new SlaPredictionService().predict({ requisitionAgeDays: 40, slaDays: 45, interviewPendingCount: 4, managerDelayDays: 5 });
assert.equal(slaRisk.riskLevel, "high");

const governance = new AiGovernanceService().createGovernanceEvent({
  entityType: "Recommendation",
  entityId: 1,
  modelName: "rules",
  modelVersion: "v1",
  scoringConfigVersion: "cfg1",
  inputFeatures: { gender: "redacted", skills: ["SQL"] },
  output: { score: 90 }
});
assert.equal("gender" in governance.inputFeatureSummary, false);
assert.equal(governance.automaticRejection, false);

const fraud = new CandidateFraudRiskService().score({ failedOtpAttempts: 4, suspiciousDomain: true, resumeMismatch: true });
assert.equal(fraud.automaticRejection, false);
assert.equal(fraud.riskLevel, "high");

const jobBoard = new JobBoardPublishingService().publish({
  providerKey: "linkedin",
  requisition: { status: "Draft" },
  posting: {}
});
assert.equal((await jobBoard).published, false);

const providerResult = normalizeProviderResult({ provider: "assessment", providerRef: "abc", payload: { status: "completed", score: 82 } });
assert.equal(providerResult.normalized.score, 82);

const readinessDb = {
  prepare(sql) {
    return {
      get(...params) {
        if (sql.includes("FROM feature_flags")) {
          const enabledFlags = new Set(["recommendations.semantic_match"]);
          return { enabled: enabledFlags.has(params[1]) ? 1 : 0 };
        }
        if (sql.includes("FROM integration_providers")) {
          return { last_checked_at: "2026-06-04T00:00:00.000Z" };
        }
        if (sql.includes("FROM provider_call_logs")) {
          return null;
        }
        return null;
      }
    };
  }
};
const readiness = providerReadiness({
  db: readinessDb,
  tenantId: 1,
  env: {
    OPENAI_API_KEY: "real-looking-secret-value",
    SMTP_HOST: "smtp.example.com",
    SMTP_USER: "mailer@example.com",
    SMTP_PASS: "real-looking-password",
    EMAIL_FROM: "hr@example.com"
  }
});
const azureOpenAi = readiness.find((provider) => provider.provider_key === "azure-openai");
assert.equal(azureOpenAi.configured, true);
assert.equal(azureOpenAi.mode, "production");
assert.equal(JSON.stringify(readiness).includes("real-looking-secret-value"), false);
const docusign = readiness.find((provider) => provider.provider_key === "docusign");
assert.equal("missing_credential_names" in docusign, false);
assert.equal("missing_environment_variables" in docusign, false);
assert.equal("required_env_vars" in docusign, false);
assert.equal(docusign.mode, "local");

const twilioEnv = {
  TWILIO_ENABLED: "true",
  TWILIO_MODE: "sandbox",
  TWILIO_ACCOUNT_SID: "AC_test",
  TWILIO_AUTH_TOKEN: "token",
  TWILIO_FROM_NUMBER: "+15550000000",
  TWILIO_WEBHOOK_SECRET: "local-secret"
};
assert.equal(twilioRuntimeStatus(twilioEnv).sms_configured, true);
assert.ok(createTwilioNotificationProvider({ env: {} }) instanceof MockNotificationProvider);
assert.ok(createTwilioNotificationProvider({ env: twilioEnv }) instanceof TwilioMessagingProvider);
assert.equal(twilioRuntimeStatus({ TWILIO_ENABLED: "true", TWILIO_ACCOUNT_SID: "AC_test", TWILIO_AUTH_TOKEN: "token" }).configured, true);
const twilioConnection = await testTwilioConnection({
  env: twilioEnv,
  fetchImpl: async (url, options) => {
    assert.ok(String(url).includes("/Accounts/AC_test.json"));
    assert.ok(options.headers.authorization.startsWith("Basic "));
    return { ok: true, json: async () => ({ status: "active", type: "Trial" }) };
  }
});
assert.equal(twilioConnection.connected, true);
let twilioForm = null;
const twilioSend = await sendTwilioMessage({
  env: twilioEnv,
  to: "+15551112222",
  body: "Interview reminder",
  channel: "sms",
  fetchImpl: async (_url, options) => {
    twilioForm = options.body;
    return { ok: true, json: async () => ({ sid: "SM_test", status: "queued" }) };
  }
});
assert.equal(twilioSend.sent, true);
assert.equal(twilioForm.get("From"), "+15550000000");
assert.equal(twilioForm.get("To"), "+15551112222");

const redacted = redactForAi({ full_name: "Candidate Name", email: "person@example.com", skills: ["SQL"], note: "Call +971 50 123 4567" });
assert.equal("full_name" in redacted, false);
assert.equal("email" in redacted, false);
assert.equal(redacted.note.includes("[redacted-phone]"), true);
const mockAi = createOpenAiProvider({ env: { OPENAI_ENABLED: "false" } });
const mockAiResult = await mockAi.recommendationExplanation({ payload: { factors: [{ factor: "skills_match", value: 90 }], hard_filters: [] } });
assert.equal(mockAiResult.used, false);
assert.equal(mockAiResult.explanation.human_review_required, true);
const fakeClient = {
  responses: {
    create: async (request) => {
      assert.equal(request.store, false);
      assert.equal(request.text.format.name, "rmm_recommendation_explanation");
      assert.equal(JSON.stringify(request).includes("person@example.com"), false);
      return {
        id: "resp_test",
        output_text: JSON.stringify({
          summary: "Strong evidence for recruiter review.",
          strengths: ["SQL evidence"],
          risks: ["Human review required"],
          recruiter_next_step: "Review the stored evidence.",
          confidence: 0.8,
          human_review_required: true
        }),
        usage: { input_tokens: 10, output_tokens: 12, total_tokens: 22 }
      };
    }
  }
};
const liveShapeAi = createOpenAiProvider({ env: { OPENAI_ENABLED: "true", OPENAI_API_KEY: "sk-test", OPENAI_FAST_MODEL: "gpt-test" }, client: fakeClient });
const liveShapeResult = await liveShapeAi.recommendationExplanation({ payload: { candidate: { email: "person@example.com", skills: ["SQL"] }, factors: [] } });
assert.equal(liveShapeResult.used, true);
assert.equal(liveShapeResult.requestId, "resp_test");

const payrollReq = {
  title: "Payroll Implementation Specialist",
  jd_summary: "Lead payroll migration, GCC labor law controls, vendor governance, and HRIS rollout.",
  required_skills: ["Payroll", "GCC labor law", "Data migration"],
  nice_to_have: ["Vendor governance"]
};
const strongPayrollCandidate = {
  full_name: "Private Candidate",
  email: "private@example.com",
  skills: ["Payroll", "Data migration", "Vendor governance"],
  languages: ["English"],
  location: "Dubai",
  work_auth: "GCC work authorized",
  profile: { talent_pools: ["HRIS rollout"], experience_years: 7 }
};
const unrelatedCandidate = {
  skills: ["React", "CSS", "Brand design"],
  languages: ["English"],
  location: "Remote",
  work_auth: "Unknown",
  profile: { talent_pools: ["Frontend"], experience_years: 4 }
};
const strongVector = localVectorMatch({ requisition: payrollReq, candidate: strongPayrollCandidate, application: { matched_skills: ["Payroll"] } });
const weakVector = localVectorMatch({ requisition: payrollReq, candidate: unrelatedCandidate, application: { matched_skills: [] } });
assert.ok(strongVector.score > weakVector.score);
assert.ok(strongVector.matched_concepts.includes("payroll"));
const candidateVectorText = candidateEmbeddingText(strongPayrollCandidate, {});
assert.equal(candidateVectorText.includes("private@example.com"), false);
assert.equal(candidateVectorText.includes("Private Candidate"), false);

const screeningTransitions = allowedTransitionsFor({ stage: "Screening", status: "Active" });
assert.ok(screeningTransitions.some((transition) => transition.target_stage === "HM Review"));
assert.equal(validateTransition({ stage: "Screening", status: "Active" }, { stage: "Hired" }).ok, false);
assert.equal(validateTransition({ stage: "Screening", status: "Active" }, { stage: "Screening" }).code, "TRANSITION_REASON_REQUIRED");
assert.equal(validateTransition({ stage: "Screening", status: "Active" }, { stage: "Screening", reason: "Candidate requested pause", confirmed: true }).ok, true);
assert.equal(validateTransition({ stage: "Interview", status: "Active" }, { stage: "Offer", confirmed: false }).code, "TRANSITION_CONFIRMATION_REQUIRED");

assert.equal(moduleAiRegistry.pipeline.title, "AI Pipeline Flow Optimizer");
const localAiResult = analyzeModuleAi({
  moduleKey: "pipeline",
  actionKey: "bottlenecks",
  data: {
    pipeline: {
      columns: [
        { stage: "Applied", cards: [{ id: 1, updated_at: new Date(Date.now() - 9 * 86400000).toISOString() }] },
        { stage: "Interview", cards: [] }
      ]
    }
  }
});
assert.equal(localAiResult.provider_mode, "local");
assert.equal(localAiResult.human_review_required, true);
assert.ok(localAiResult.recommendations[0].route.startsWith("/app/pipeline"));

const commandSnapshot = {
  metrics: { open_requisitions: 3, active_candidates: 8 },
  reports: { byStage: [{ stage: "Applied", count: 6 }] },
  aiInsights: {
    sla_predictions: [{ req_code: "REQ-001", risk: "High", reason: "SLA aging" }],
    offer_predictions: [{ candidate_name: "Test Candidate", acceptance_risk: "High", reason: "Offer expiry" }]
  }
};
const dailyBrief = analyzeModuleAi({ moduleKey: "command", actionKey: "daily-brief", data: commandSnapshot });
const criticalRisks = analyzeModuleAi({ moduleKey: "command", actionKey: "critical-risks", data: commandSnapshot });
assert.equal(dailyBrief.title, "Daily hiring operations brief");
assert.equal(criticalRisks.title, "Urgent hiring risk queue");
assert.notEqual(dailyBrief.summary, criticalRisks.summary);
assert.ok(criticalRisks.recommendations.some((recommendation) => recommendation.route.includes("/app/offers")));

const priority = calculateInterviewPriority({
  application: {
    id: 501,
    candidate_id: 301,
    requisition_id: 201,
    stage: "Interview",
    status: "Active",
    score: 88,
    matched_skills_json: JSON.stringify(["Payroll", "Data migration", "GCC labor law"]),
    missing_skills_json: JSON.stringify([]),
    submitted_at: "2026-05-20T00:00:00.000Z",
    updated_at: "2026-06-01T00:00:00.000Z"
  },
  candidate: {
    id: 301,
    full_name: "Priority Candidate",
    notice_period_days: 20,
    consent_flag: 1,
    skills_json: JSON.stringify(["Payroll", "Data migration", "GCC labor law", "Vendor governance"]),
    profile_json: JSON.stringify({ experience_years: 7 }),
    last_activity_at: "2026-06-07T00:00:00.000Z"
  },
  requisition: {
    id: 201,
    title: "Payroll Implementation Specialist",
    req_code: "REQ-TEST-201",
    required_skills_json: JSON.stringify(["Payroll", "Data migration", "GCC labor law"]),
    sla_days: 35,
    created_at: "2026-05-01T00:00:00.000Z",
    budget_max: 52000,
    currency: "AED",
    openings: 1
  },
  assessments: [{ score: 92 }],
  events: [{ event_type: "screen", notes: "Recruiter screen completed" }],
  generatedAt: "2026-06-08T00:00:00.000Z"
});
assert.equal(priority.formula_version, INTERVIEW_PRIORITY_FORMULA_VERSION);
assert.equal(priority.provider_mode, "local");
assert.ok(priority.priority_score >= 70);
assert.ok(["High", "Critical"].includes(priority.priority_category));
assert.equal(priority.eligibility_status, "Eligible for prioritization");
assert.ok(priority.strongest_factors.length > 0);
assert.equal(priority.component_scores.mandatory_skill_coverage.available, true);
assert.equal(JSON.stringify(priority).includes("gender"), false);

console.log("Service unit checks passed");
