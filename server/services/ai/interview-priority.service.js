export const INTERVIEW_PRIORITY_FORMULA_VERSION = "interview-priority-local-v1";

export const DEFAULT_INTERVIEW_PRIORITY_WEIGHTS = {
  candidate_job_match: 0.25,
  mandatory_skill_coverage: 0.15,
  relevant_experience_quality: 0.12,
  assessment_performance: 0.10,
  recruiter_screening_outcome: 0.08,
  requisition_urgency_sla_risk: 0.10,
  candidate_availability_notice_risk: 0.06,
  candidate_engagement_dropoff_risk: 0.06,
  pipeline_age_delay_risk: 0.05,
  critical_role_business_impact: 0.03
};

export const DEFAULT_INTERVIEW_PRIORITY_CATEGORIES = [
  { label: "Critical priority", min: 85, short_label: "Critical" },
  { label: "High priority", min: 70, short_label: "High" },
  { label: "Standard priority", min: 50, short_label: "Standard" },
  { label: "Low priority", min: 30, short_label: "Low" },
  { label: "Hold or incomplete-data review", min: 0, short_label: "Review required" }
];

const ELIGIBLE_STAGES = new Set(["Screening", "HM Review", "Interview"]);

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function parseJson(value, fallback = null) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function daysBetween(start, end = new Date()) {
  if (!start) return 0;
  const time = new Date(start).getTime();
  if (Number.isNaN(time)) return 0;
  return Math.max(0, Math.round((end.getTime() - time) / 86400000));
}

function scoreCategory(score, categories = DEFAULT_INTERVIEW_PRIORITY_CATEGORIES) {
  return [...categories].sort((a, b) => b.min - a.min).find((category) => score >= category.min) || categories[categories.length - 1];
}

function topFactors(componentScores) {
  return Object.entries(componentScores)
    .filter(([, value]) => value.available)
    .sort((a, b) => b[1].weighted_points - a[1].weighted_points)
    .slice(0, 3)
    .map(([key, value]) => ({
      key,
      label: value.label,
      score: Math.round(value.normalized * 100),
      evidence: value.evidence
    }));
}

function riskFactors({ application, candidate, requisition, duplicateReview, assessmentAverage, missingData }) {
  const risks = [];
  if (!candidate.consent_flag) risks.push("Candidate consent is missing.");
  if (duplicateReview) risks.push("Duplicate or integrity review must be resolved before relying on the recommendation.");
  if (Number(candidate.notice_period_days || 0) > 60) risks.push("Long notice period may increase scheduling and offer timing risk.");
  if (daysBetween(application.updated_at) > 7) risks.push("Application has been delayed in the current pipeline stage.");
  if (daysBetween(requisition.created_at) > Number(requisition.sla_days || 30) * 0.8) risks.push("Requisition is approaching SLA pressure.");
  if (assessmentAverage === null) risks.push("Assessment evidence is missing.");
  if (missingData.length) risks.push(`Data quality warnings: ${missingData.join(", ")}.`);
  return risks;
}

function recommendedWindow(score, candidate) {
  if (score >= 85) return "Schedule in the next 24 hours";
  if (score >= 70) return Number(candidate.notice_period_days || 0) <= 30 ? "Schedule within 2 business days" : "Request availability this week";
  if (score >= 50) return "Schedule in the next 5 business days";
  if (score >= 30) return "Review missing evidence before scheduling";
  return "Hold until recruiter review completes";
}

function recommendedAction({ eligibilityStatus, category, duplicateReview, missingData, hasInterview }) {
  if (eligibilityStatus === "Not currently interview eligible") return "Review candidate";
  if (duplicateReview) return "Resolve duplicate review";
  if (missingData.some((item) => item.includes("assessment"))) return "Complete missing assessment";
  if (!hasInterview && ["Critical", "High", "Standard"].includes(category.short_label)) return "Schedule interview";
  if (hasInterview) return "Complete feedback";
  return "Review candidate";
}

function deterministicExplanation({ candidate, requisition, score, category, strongest, risks }) {
  const top = strongest[0];
  const topText = top ? `${top.label.toLowerCase()} is ${top.score}%` : "available evidence is limited";
  const riskText = risks.length ? ` Key risk: ${risks[0]}` : "";
  return `${category.short_label} priority because ${topText} for ${requisition.title}. The calculated score is ${score}/100 and remains advisory; recruiter decision is required.${riskText}`;
}

export function calculateInterviewPriority({
  application,
  candidate,
  requisition,
  assessments = [],
  events = [],
  duplicateReview = null,
  existingInterview = null,
  weights = DEFAULT_INTERVIEW_PRIORITY_WEIGHTS,
  categories = DEFAULT_INTERVIEW_PRIORITY_CATEGORIES,
  generatedAt = new Date().toISOString()
}) {
  const requiredSkills = parseJson(requisition.required_skills_json, []);
  const matchedSkills = parseJson(application.matched_skills_json, []);
  const missingSkills = parseJson(application.missing_skills_json, []);
  const candidateSkills = parseJson(candidate.skills_json, []);
  const profile = parseJson(candidate.profile_json, {});
  const missingData = [];
  const interviewEligible = ELIGIBLE_STAGES.has(application.stage) && application.status === "Active";
  if (!interviewEligible) missingData.push(`stage ${application.stage} is not interview eligible`);
  if (!candidate.consent_flag) missingData.push("candidate consent");
  if (duplicateReview) missingData.push("duplicate/integrity review");
  if (!requiredSkills.length) missingData.push("required skills");
  if (!candidateSkills.length) missingData.push("candidate skills");

  const assessmentAverage = assessments.length
    ? assessments.reduce((sum, row) => sum + Number(row.score || 0), 0) / assessments.length
    : null;
  if (assessmentAverage === null) missingData.push("assessment score");

  const skillCoverage = requiredSkills.length ? matchedSkills.length / requiredSkills.length : 0;
  const scoreValue = Number(application.score || 0);
  const stageAge = daysBetween(application.updated_at || application.submitted_at);
  const reqAge = daysBetween(requisition.created_at);
  const slaRatio = Number(requisition.sla_days || 30) ? reqAge / Number(requisition.sla_days || 30) : 0;
  const eventTypes = events.map((event) => `${event.event_type || ""} ${event.notes || ""}`.toLowerCase());
  const screeningSignal = eventTypes.some((event) => event.includes("screen")) ? 0.75 : application.stage === "Interview" ? 0.9 : 0.55;
  const experienceYears = Number(profile.experience_years || profile.years_experience || 0);
  const componentScores = {
    candidate_job_match: {
      label: "Candidate-to-job match",
      normalized: clamp01(scoreValue / 100),
      available: true,
      evidence: `${scoreValue}% current application match`
    },
    mandatory_skill_coverage: {
      label: "Mandatory skill coverage",
      normalized: clamp01(skillCoverage),
      available: requiredSkills.length > 0,
      evidence: `${matchedSkills.length}/${requiredSkills.length || 0} required skills covered`
    },
    relevant_experience_quality: {
      label: "Relevant experience quality",
      normalized: clamp01(experienceYears ? experienceYears / 8 : (scoreValue / 100) * 0.7),
      available: Boolean(experienceYears || scoreValue),
      evidence: experienceYears ? `${experienceYears} years relevant profile experience` : "Derived from application match evidence"
    },
    assessment_performance: {
      label: "Assessment performance",
      normalized: assessmentAverage === null ? 0 : clamp01(assessmentAverage / 100),
      available: assessmentAverage !== null,
      evidence: assessmentAverage === null ? "No assessment completed" : `${Math.round(assessmentAverage)}% average assessment result`
    },
    recruiter_screening_outcome: {
      label: "Recruiter screening outcome",
      normalized: clamp01(screeningSignal),
      available: true,
      evidence: `Current stage is ${application.stage}`
    },
    requisition_urgency_sla_risk: {
      label: "Requisition urgency and SLA risk",
      normalized: clamp01(slaRatio),
      available: true,
      evidence: `${reqAge} days open against ${requisition.sla_days || 30} day SLA`
    },
    candidate_availability_notice_risk: {
      label: "Candidate availability/notice risk",
      normalized: clamp01(1 - Math.min(Number(candidate.notice_period_days || 0), 90) / 90),
      available: candidate.notice_period_days !== null && candidate.notice_period_days !== undefined,
      evidence: `${candidate.notice_period_days || 0} day notice period`
    },
    candidate_engagement_dropoff_risk: {
      label: "Candidate engagement/drop-off risk",
      normalized: clamp01(1 - Math.min(daysBetween(candidate.last_activity_at), 21) / 21),
      available: Boolean(candidate.last_activity_at),
      evidence: `${daysBetween(candidate.last_activity_at)} days since candidate activity`
    },
    pipeline_age_delay_risk: {
      label: "Pipeline age and delay risk",
      normalized: clamp01(stageAge / 14),
      available: true,
      evidence: `${stageAge} days in current stage`
    },
    critical_role_business_impact: {
      label: "Critical-role or business impact",
      normalized: clamp01((Number(requisition.budget_max || 0) >= 45000 ? 0.85 : 0.55) + (Number(requisition.openings || 1) > 1 ? 0.1 : 0)),
      available: true,
      evidence: `${requisition.currency || "AED"} ${requisition.budget_max || 0} max budget and ${requisition.openings || 1} opening(s)`
    }
  };
  Object.entries(componentScores).forEach(([key, value]) => {
    value.weight = weights[key] || 0;
    value.weighted_points = value.available ? value.normalized * value.weight * 100 : 0;
  });
  const rawScore = Object.values(componentScores).reduce((sum, component) => sum + component.weighted_points, 0);
  const eligibilityStatus = !interviewEligible
    ? "Not currently interview eligible"
    : (!candidate.consent_flag || duplicateReview || missingData.length > 2)
      ? "Needs recruiter review"
      : "Eligible for prioritization";
  const priorityScore = Math.round(Math.max(0, Math.min(100, rawScore)));
  const category = scoreCategory(priorityScore, categories);
  const strongestFactors = topFactors(componentScores);
  const risks = riskFactors({ application, candidate, requisition, duplicateReview, assessmentAverage, missingData });
  const action = recommendedAction({ eligibilityStatus, category, duplicateReview, missingData, hasInterview: Boolean(existingInterview) });
  return {
    application_id: application.id,
    candidate_id: candidate.id,
    candidate_name: candidate.full_name,
    requisition_id: requisition.id,
    requisition_title: requisition.title,
    req_code: requisition.req_code,
    priority_score: priorityScore,
    priority_category: category.short_label,
    eligibility_status: eligibilityStatus,
    component_scores: componentScores,
    weight_configuration: weights,
    strongest_factors: strongestFactors,
    risk_factors: risks,
    missing_data: [...new Set(missingData)],
    recommended_time_window: recommendedWindow(priorityScore, candidate),
    recommended_action: action,
    formula_version: INTERVIEW_PRIORITY_FORMULA_VERSION,
    provider_mode: "local",
    explanation: deterministicExplanation({ candidate, requisition, score: priorityScore, category, strongest: strongestFactors, risks }),
    current_interview_status: existingInterview?.outcome || "Needs scheduling",
    availability: Number(candidate.notice_period_days || 0) <= 30 ? "Available soon" : "Notice constrained",
    sla_risk: slaRatio >= 1 ? "At Risk" : slaRatio >= 0.75 ? "Watch" : "Healthy",
    generated_at: generatedAt
  };
}

export function rowToPriority(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenant_id: row.tenant_id,
    run_id: row.run_id,
    application_id: row.application_id,
    candidate_id: row.candidate_id,
    candidate_name: row.candidate_name,
    requisition_id: row.requisition_id,
    requisition_title: row.requisition_title,
    req_code: row.req_code,
    priority_score: row.priority_score,
    priority_category: row.override_category || row.priority_category,
    calculated_category: row.priority_category,
    override_category: row.override_category || null,
    override_reason: row.override_reason || null,
    eligibility_status: row.eligibility_status,
    component_scores: parseJson(row.component_scores_json, {}),
    weight_configuration: parseJson(row.weight_config_json, DEFAULT_INTERVIEW_PRIORITY_WEIGHTS),
    strongest_factors: parseJson(row.strongest_factors_json, []),
    risk_factors: parseJson(row.risk_factors_json, []),
    missing_data: parseJson(row.missing_data_json, []),
    recommended_time_window: row.recommended_time_window,
    recommended_action: row.recommended_action,
    explanation: row.explanation,
    formula_version: row.formula_version,
    provider_mode: row.provider_mode,
    current_interview_status: row.current_interview_status,
    availability: row.availability,
    sla_risk: row.sla_risk,
    generated_at: row.generated_at
  };
}
