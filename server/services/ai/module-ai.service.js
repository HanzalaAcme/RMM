const FORMULA_VERSION = "local-rmm-ai-v1";

export const moduleAiRegistry = {
  command: {
    title: "AI Hiring Operations Command",
    actions: ["daily-brief", "critical-risks", "workload-balance", "executive-queue", "anomaly-monitor"]
  },
  requisitions: {
    title: "AI Requisition Architect",
    actions: ["requirements", "jd-review", "risk", "supply-readiness", "duplicates"]
  },
  "job-postings": {
    title: "AI Sourcing and Posting Optimizer",
    actions: ["copy-review", "channel-recommendations", "localization", "conversion-diagnosis", "readiness"]
  },
  "applicant-portal": {
    title: "AI Application Intake Guard",
    actions: ["resume-parse", "completeness", "duplicate-check", "consent-quality", "role-fit"]
  },
  candidates: {
    title: "AI Talent Profile Intelligence",
    actions: ["profile-summary", "semantic-search", "skill-gaps", "integrity-review", "next-best-roles"]
  },
  pipeline: {
    title: "AI Pipeline Flow Optimizer",
    actions: ["bottlenecks", "next-best-action", "stale-candidates", "shortlist-priority", "dropoff-risk"]
  },
  planner: {
    title: "AI Recruitment Planner Assistant",
    actions: ["weekly-plan", "scheduling-risks", "workload-balance", "deadline-risk"]
  },
  interviews: {
    title: "AI Interview Intelligence",
    actions: ["interview-kit", "slot-recommendations", "scorecard-review", "feedback-quality", "panel-consensus"]
  },
  offers: {
    title: "AI Offer Decision Support",
    actions: ["acceptance-risk", "compensation-alignment", "approval-friction", "expiry-risk", "follow-up"]
  },
  preboarding: {
    title: "AI Joining Readiness Coordinator",
    actions: ["readiness", "missing-documents", "delay-prediction", "dropoff-risk", "reminder-ownership"]
  },
  agencies: {
    title: "AI Agency Performance Analyst",
    actions: ["quality", "sla-breach", "fee-efficiency", "duplicate-submissions", "partner-actions"]
  },
  "talent-pools": {
    title: "AI Talent Rediscovery Engine",
    actions: ["suggested-pools", "rediscovery", "campaign-priority", "consent-eligibility", "role-match"]
  },
  analytics: {
    title: "AI Recruitment Analytics Copilot",
    actions: ["funnel-root-cause", "source-roi", "sla-forecast", "trend-explanation", "executive-narrative"]
  },
  integrations: {
    title: "AI Integration Readiness Advisor",
    actions: ["provider-health", "failure-impact", "configuration-readiness", "retry-recovery"]
  },
  admin: {
    title: "AI Governance and Configuration Advisor",
    actions: ["scoring-simulation", "policy-validation", "permission-risk", "feature-flags", "formula-readiness"]
  },
  audit: {
    title: "AI Compliance Evidence Analyst",
    actions: ["audit-anomalies", "evidence-completeness", "consent-retention-risk", "actor-traceability"]
  },
  "ai-insights": {
    title: "AI Talent Optimization Studio",
    actions: ["resume-intelligence", "semantic-search", "candidate-ranking", "interview-intelligence", "offer-intelligence", "risk-intelligence", "governance"]
  }
};

export function resolveModuleAiAction(moduleKey, requestedAction, question = "") {
  const actions = moduleAiRegistry[moduleKey]?.actions || [];
  if (actions.includes(requestedAction)) return requestedAction;
  if (requestedAction !== "custom-analysis") return null;
  const words = new Set(String(question).toLowerCase().match(/[a-z0-9]+/g) || []);
  let best = { key: actions[0] || null, score: -1 };
  actions.forEach((key) => {
    const score = key.split("-").reduce((total, word) => total + (words.has(word) ? 1 : 0), 0);
    if (score > best.score) best = { key, score };
  });
  return best.key;
}

export function moduleAiActionContract(moduleKey, actionKey) {
  if (!moduleAiRegistry[moduleKey]?.actions.includes(actionKey)) return null;
  return {
    module: moduleKey,
    action: actionKey,
    mode: "decision-support",
    mutates_records: false,
    human_review_required: true,
    tenant_scoped: true,
    evidence_required: true
  };
}

function pct(numerator, denominator) {
  return Math.round((Number(numerator || 0) / Math.max(1, Number(denominator || 0))) * 100);
}

function daysSince(value) {
  const date = value ? new Date(value).getTime() : Date.now();
  return Math.max(0, Math.round((Date.now() - date) / 86400000));
}

function topBy(items, scorer) {
  return [...(items || [])].sort((a, b) => Number(scorer(b) || 0) - Number(scorer(a) || 0))[0];
}

function buildRecommendation(label, route, entityType = null, entityId = null, permission = "staff:read") {
  return {
    label,
    action_type: route ? "navigate" : "review",
    route,
    entity_type: entityType,
    entity_id: entityId,
    required_permission: permission
  };
}

function result({ feature, title, summary, severity = "Info", confidence = 0.78, metrics = [], evidence = [], recommendations = [] }) {
  return {
    feature,
    provider_mode: "local",
    title,
    summary,
    severity,
    confidence,
    metrics,
    evidence,
    recommendations,
    formula_version: FORMULA_VERSION,
    generated_at: new Date().toISOString(),
    human_review_required: true
  };
}

export function analyzeModuleAi({ moduleKey, actionKey, data }) {
  const moduleConfig = moduleAiRegistry[moduleKey] || moduleAiRegistry.command;
  const feature = `${moduleKey}.${actionKey}`;
  const requisitions = data.requisitions || [];
  const reports = data.reports || {};
  const aiInsights = data.aiInsights || {};
  const candidates = data.candidates || [];
  const pipelineColumns = data.pipeline?.columns || [];
  const interviews = data.interviews?.interviews || [];
  const offers = data.offers?.offers || [];
  const preboarding = data.preboarding?.tasks || [];
  const agencies = data.agencies?.agencies || [];
  const integrations = data.integrations?.providers || [];
  const postings = data["job-postings"]?.postings || [];
  const talentPools = data["talent-pools"] || {};
  const admin = data.admin || {};
  const auditSnapshot = data.audit || {};
  const sourceRows = reports.sources || [];
  const complianceRisks = aiInsights.compliance_risks || [];
  const readiness = aiInsights.readiness || {};

  if (moduleKey === "pipeline") {
    const stageMetrics = pipelineColumns.map((column) => {
      const cards = column.cards || [];
      const overdue = cards.filter((card) => daysSince(card.updated_at) > 7).length;
      return { stage: column.stage, count: cards.length, overdue, avg_days: Math.round(cards.reduce((sum, card) => sum + daysSince(card.updated_at), 0) / Math.max(1, cards.length)) };
    });
    const worst = stageMetrics.slice().sort((a, b) => (b.overdue + b.count) - (a.overdue + a.count))[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: worst ? `${worst.stage} needs attention with ${worst.count} active candidates and ${worst.overdue} stale records.` : "No active pipeline pressure detected.",
      severity: worst?.overdue ? "High" : "Medium",
      confidence: 0.84,
      metrics: stageMetrics.map((stage) => ({ label: stage.stage, value: stage.count, helper: `${stage.overdue} stale, avg ${stage.avg_days}d` })),
      evidence: stageMetrics.map((stage) => `${stage.stage}: ${stage.count} candidates, ${stage.overdue} stale`),
      recommendations: [
        buildRecommendation("Open highest-pressure pipeline stage", worst ? `/app/pipeline?stage=${encodeURIComponent(worst.stage)}#pipeline-board` : "/app/pipeline#pipeline-board", "pipeline_stage", null),
        buildRecommendation("Review shortlist priorities", "/app/ai-insights#cv-optimizer", "ai_workbench", null)
      ]
    });
  }

  if (moduleKey === "planner") {
    const summary = data.planner || {};
    const schedulingRisk = Number(summary.interviews_awaiting_scheduling || 0);
    const overdue = Number(summary.overdue_tasks || 0);
    const weeklyPlan = actionKey === "weekly-plan";
    return result({
      feature,
      title: weeklyPlan ? "Recruitment plan for the week" : "Recruitment scheduling risk queue",
      summary: weeklyPlan
        ? `${Number(summary.open_tasks || 0)} open tasks, ${Number(summary.meetings_today || 0)} meetings today, and ${schedulingRisk} interviews awaiting scheduling are visible in the current workspace.`
        : `${schedulingRisk} interviews awaiting scheduling and ${overdue} overdue tasks need owner review.`,
      severity: schedulingRisk || overdue ? "High" : "Info",
      confidence: 0.8,
      metrics: [
        { label: "Open tasks", value: Number(summary.open_tasks || 0) },
        { label: "Overdue", value: overdue },
        { label: "Scheduling gaps", value: schedulingRisk }
      ],
      evidence: [
        `${schedulingRisk} interviews currently await scheduling`,
        `${overdue} planner tasks are overdue`,
        `${Number(summary.meetings_today || 0)} recruitment meetings are scheduled today`
      ],
      recommendations: [
        buildRecommendation("Open planner task board", "/app/planner#task-board", "planner", null),
        ...(schedulingRisk ? [buildRecommendation("Open interviews needing scheduling", "/app/interviews#needs-scheduling", "interview", null)] : [])
      ]
    });
  }

  if (moduleKey === "requisitions") {
    const risks = requisitions.filter((req) => req.sla_health !== "Healthy" || Number(req.pending_approvals || 0) > 0);
    const top = risks[0] || requisitions[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: risks.length ? `${risks.length} requisitions need approval or SLA review. Start with ${top.req_code}.` : "Current requisitions look healthy against approval and SLA signals.",
      severity: risks.length ? "High" : "Low",
      confidence: 0.82,
      metrics: [
        { label: "Open requisitions", value: requisitions.filter((req) => req.status === "Open").length },
        { label: "Approval holds", value: requisitions.filter((req) => req.status === "Pending Approval").length },
        { label: "SLA risks", value: requisitions.filter((req) => req.sla_health === "At Risk").length }
      ],
      evidence: risks.slice(0, 5).map((req) => `${req.req_code}: ${req.sla_health}, ${req.pending_approvals} pending approvals`),
      recommendations: [
        buildRecommendation("Open requisition detail", top ? `/app/requisitions/${top.id}` : "/app/requisitions", "requisition", top?.id),
        buildRecommendation("Open pipeline filtered by requisition", top ? `/app/pipeline?requisitionId=${top.id}#pipeline-board` : "/app/pipeline#pipeline-board", "requisition", top?.id)
      ]
    });
  }

  if (moduleKey === "candidates" || moduleKey === "applicant-portal") {
    if (moduleKey === "applicant-portal") {
      const intakeIssues = candidates.filter((candidate) => !(candidate.skills || []).length || !candidate.consent_flag);
      const parsingReady = readiness.resume_parsing?.parsed_documents || 0;
      return result({
        feature,
        title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
        summary: `${candidates.length} applicant profiles are in intake. ${intakeIssues.length} need resume, consent, or completeness review before downstream HR processing.`,
        severity: intakeIssues.length ? "Medium" : "Low",
        confidence: 0.79,
        metrics: [
          { label: "Applicants", value: candidates.length },
          { label: "Parsed CVs", value: parsingReady },
          { label: "Needs review", value: intakeIssues.length }
        ],
        evidence: intakeIssues.slice(0, 5).map((candidate) => `${candidate.full_name}: ${candidate.consent_flag ? "resume/profile incomplete" : "consent missing"}`),
        recommendations: [
          buildRecommendation("Open parsing queue", "/app/ai-insights#resume-parsing-queue", "ai_workbench", null),
          buildRecommendation("Review applicant intake", "/app/applicant-portal", "candidate", null),
          buildRecommendation("Open duplicate and consent review", "/app/candidates#candidate-directory", "candidate", intakeIssues[0]?.id || null)
        ]
      });
    }
    const incomplete = candidates.filter((candidate) => !(candidate.skills || []).length || !candidate.consent_flag);
    const top = candidates[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${candidates.length} candidate profiles are available. ${incomplete.length} need profile, consent, or resume quality review.`,
      severity: incomplete.length ? "Medium" : "Low",
      confidence: 0.76,
      metrics: [
        { label: "Profiles", value: candidates.length },
        { label: "Consent complete", value: candidates.filter((candidate) => candidate.consent_flag).length },
        { label: "Needs review", value: incomplete.length }
      ],
      evidence: incomplete.slice(0, 5).map((candidate) => `${candidate.full_name}: profile or consent review required`),
      recommendations: [
        buildRecommendation("Open candidate detail", top ? `/app/candidates/${top.id}` : "/app/candidates", "candidate", top?.id),
        buildRecommendation("Run semantic search", "/app/ai-insights#semantic-search", "ai_workbench", null)
      ]
    });
  }

  if (moduleKey === "job-postings") {
    const draftPostings = postings.filter((posting) => posting.status === "Draft");
    const stalePublished = postings.filter((posting) => posting.status === "Published" && daysSince(posting.posted_at) > 21);
    const weakestSource = sourceRows.length ? [...sourceRows].sort((a, b) => Number(a.interview_rate || 0) - Number(b.interview_rate || 0))[0] : null;
    const bestSource = topBy(sourceRows, (source) => source.interview_rate);
    const topPosting = draftPostings[0] || stalePublished[0] || postings[0];
    const evidence = [
      ...draftPostings.slice(0, 3).map((posting) => `${posting.req_code}: draft posting still needs publishing review on ${posting.channel}`),
      ...stalePublished.slice(0, 3).map((posting) => `${posting.req_code}: published ${daysSince(posting.posted_at)} days ago on ${posting.channel}`),
      ...(weakestSource ? [`${weakestSource.source}: ${weakestSource.interview_rate || 0}% interview conversion from visible applications`] : [])
    ].slice(0, 5);
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: postings.length
        ? `${draftPostings.length} postings need publishing attention, while ${stalePublished.length} live postings should be reviewed for freshness and channel quality. ${bestSource ? `${bestSource.source} is currently the strongest visible source.` : ""}`.trim()
        : "No postings are loaded yet, so publishing intelligence will activate after requisitions are posted.",
      severity: draftPostings.length || stalePublished.length ? "Medium" : "Low",
      confidence: 0.81,
      metrics: [
        { label: "Postings", value: postings.length },
        { label: "Draft", value: draftPostings.length },
        { label: "Stale live", value: stalePublished.length },
        { label: "Best source", value: bestSource?.source || "Pending" }
      ],
      evidence,
      recommendations: [
        buildRecommendation("Open posting queue", "/app/job-postings#posting-queue", "job_posting", topPosting?.id || null),
        buildRecommendation("Optimize job description copy", "/app/ai-insights#jd-optimizer", "ai_workbench", null),
        buildRecommendation("Review source analytics", "/app/analytics#analytics-overview", "analytics", null)
      ]
    });
  }

  if (moduleKey === "interviews") {
    const feedbackDue = interviews.filter((interview) => ["Scheduled", "Feedback due"].includes(interview.outcome));
    const top = feedbackDue[0] || interviews[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${feedbackDue.length} interviews need scheduling or feedback attention.`,
      severity: feedbackDue.length ? "Medium" : "Low",
      metrics: [
        { label: "Interviews", value: interviews.length },
        { label: "Feedback due", value: feedbackDue.length },
        { label: "Passed", value: interviews.filter((interview) => interview.outcome === "Passed").length }
      ],
      evidence: feedbackDue.slice(0, 5).map((interview) => `${interview.candidate_name}: ${interview.outcome}`),
      recommendations: [buildRecommendation("Open interview detail", top ? `/app/interviews/${top.id}` : "/app/interviews", "interview", top?.id)]
    });
  }

  if (moduleKey === "offers") {
    const risky = offers.filter((offer) => offer.status === "Pending Approval" || Number(offer.variance_percent || 0) > 5);
    const top = risky[0] || offers[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${risky.length} offers need approval, expiry, or compensation review.`,
      severity: risky.length ? "High" : "Low",
      metrics: [
        { label: "Offers", value: offers.length },
        { label: "Pending", value: offers.filter((offer) => offer.status === "Pending Approval").length },
        { label: "Accepted", value: offers.filter((offer) => offer.status === "Accepted").length }
      ],
      evidence: risky.slice(0, 5).map((offer) => `${offer.candidate_name}: ${offer.status}, variance ${offer.variance_percent || 0}%`),
      recommendations: [buildRecommendation("Open offer detail", top ? `/app/offers/${top.id}` : "/app/offers", "offer", top?.id)]
    });
  }

  if (moduleKey === "preboarding") {
    const pending = preboarding.filter((task) => task.status !== "Completed");
    const top = pending[0] || preboarding[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${pending.length} joining tasks are open. Prioritize document and owner follow-up near due dates.`,
      severity: pending.length ? "Medium" : "Low",
      metrics: [
        { label: "Tasks", value: preboarding.length },
        { label: "Open", value: pending.length },
        { label: "Ready", value: pct(preboarding.length - pending.length, preboarding.length) + "%" }
      ],
      evidence: pending.slice(0, 5).map((task) => `${task.candidate_name}: ${task.title} due ${task.due_date}`),
      recommendations: [buildRecommendation("Open preboarding queue", "/app/preboarding#preboarding-queue", "preboarding_task", top?.id)]
    });
  }

  if (moduleKey === "agencies") {
    const weak = agencies.filter((agency) => Number(agency.metrics?.shortlist_rate || 0) < 30);
    const top = weak[0] || agencies[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${weak.length} agencies need quality or SLA review.`,
      severity: weak.length ? "Medium" : "Low",
      metrics: agencies.slice(0, 4).map((agency) => ({ label: agency.name, value: `${agency.metrics?.shortlist_rate || 0}%`, helper: "shortlist rate" })),
      evidence: weak.slice(0, 5).map((agency) => `${agency.name}: ${agency.metrics?.shortlist_rate || 0}% shortlist rate`),
      recommendations: [buildRecommendation("Open agency record", top ? `/app/agencies/${top.id}` : "/app/agencies", "agency", top?.id)]
    });
  }

  if (moduleKey === "talent-pools") {
    const pools = talentPools.pools || [];
    const campaigns = talentPools.campaigns || [];
    const segments = talentPools.suggested_segments || [];
    const topPool = topBy(pools, (pool) => pool.member_count);
    const topSegment = segments[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: pools.length
        ? `${pools.length} talent pools are active. ${topPool ? `${topPool.name} has the largest membership footprint.` : ""} ${topSegment ? `${topSegment.skill} is the strongest visible rediscovery segment.` : ""}`.trim()
        : topSegment
          ? `No saved pool is dominating yet. ${topSegment.skill} is the strongest skill segment to generate next.`
          : "Talent-pool recommendations will strengthen after more candidate skills and campaigns are available.",
      severity: "Info",
      confidence: 0.77,
      metrics: [
        { label: "Pools", value: pools.length },
        { label: "Campaigns", value: campaigns.length },
        { label: "Segments", value: segments.length }
      ],
      evidence: [
        ...segments.slice(0, 3).map((segment) => `${segment.skill}: ${segment.count} candidates available for rediscovery`),
        ...campaigns.slice(0, 2).map((campaign) => `${campaign.pool_name || "Unlinked pool"}: ${campaign.status || "campaign active"}`)
      ].slice(0, 5),
      recommendations: [
        buildRecommendation("Open talent pools", "/app/talent-pools", "talent_pool", topPool?.id || null),
        buildRecommendation("Generate a skill-based pool", "/app/talent-pools", "talent_pool", null),
        buildRecommendation("Run semantic rediscovery", "/app/ai-insights#semantic-search", "ai_workbench", null)
      ]
    });
  }

  if (moduleKey === "analytics") {
    const highSla = aiInsights.sla_predictions?.filter((item) => item.risk === "High") || [];
    const topSource = topBy(sourceRows, (source) => source.interview_rate);
    const weakestSource = sourceRows.length ? [...sourceRows].sort((a, b) => Number(a.interview_rate || 0) - Number(b.interview_rate || 0))[0] : null;
    const largestStage = topBy(reports.byStage || [], (stage) => stage.count);
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${highSla.length} SLA risks, ${sourceRows.length} visible sources, and ${largestStage ? `${largestStage.stage} as the largest stage concentration` : "no major stage concentration yet"} define the current analytics story.`,
      severity: highSla.length ? "High" : "Info",
      confidence: 0.83,
      metrics: [
        { label: "SLA risks", value: highSla.length },
        { label: "Sources", value: sourceRows.length },
        { label: "Top source", value: topSource?.source || "Pending" },
        { label: "Largest stage", value: largestStage?.stage || "None" }
      ],
      evidence: [
        ...highSla.slice(0, 2).map((item) => `${item.req_code}: ${item.reason}`),
        ...(topSource ? [`${topSource.source}: ${topSource.interview_rate || 0}% interview rate, avg score ${topSource.avg_score || 0}`] : []),
        ...(weakestSource ? [`${weakestSource.source}: ${weakestSource.interview_rate || 0}% interview rate needs ROI review`] : [])
      ].slice(0, 5),
      recommendations: [
        buildRecommendation("Open analytics overview", "/app/analytics#analytics-overview", "analytics", null),
        buildRecommendation("Compare source performance", "/app/job-postings#posting-queue", "job_posting", null),
        buildRecommendation("Open at-risk requisitions", "/app/requisitions?filter=At%20Risk#requisition-workbench", "requisition", null)
      ]
    });
  }

  if (moduleKey === "integrations") {
    const notReady = integrations.filter((provider) => !["Connected", "Ready", "Operational"].includes(provider.status));
    const top = notReady[0] || integrations[0];
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${notReady.length} providers require configuration, retry, or readiness review.`,
      severity: notReady.length ? "Medium" : "Low",
      metrics: [
        { label: "Providers", value: integrations.length },
        { label: "Needs config", value: notReady.length }
      ],
      evidence: notReady.slice(0, 5).map((provider) => `${provider.provider_name}: ${provider.status}`),
      recommendations: [buildRecommendation("Open provider readiness", top ? `/app/integrations/${top.id}` : "/app/integrations", "provider", top?.id)]
    });
  }

  if (moduleKey === "admin") {
    const flags = admin.flags || [];
    const disabledFlags = flags.filter((flag) => !flag.enabled);
    const scoringWeights = Object.entries(admin.scoring_weights || {});
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${flags.length} feature flags and ${scoringWeights.length} scoring weights are configured. ${disabledFlags.length} flags are currently disabled and should be reviewed against rollout intent.`,
      severity: disabledFlags.length ? "Medium" : "Low",
      confidence: 0.8,
      metrics: [
        { label: "Flags", value: flags.length },
        { label: "Disabled", value: disabledFlags.length },
        { label: "Workflow steps", value: (admin.workflow_steps || []).length },
        { label: "Scoring weights", value: scoringWeights.length }
      ],
      evidence: [
        ...disabledFlags.slice(0, 4).map((flag) => `${flag.flag_name}: disabled`),
        ...scoringWeights.slice(0, 1).map(([label, value]) => `${label}: weight ${value}`)
      ].slice(0, 5),
      recommendations: [
        buildRecommendation("Open governance settings", "/app/admin", "admin", null),
        buildRecommendation("Review provider-linked flags", "/app/integrations#provider-readiness", "provider", null),
        buildRecommendation("Open audit workspace", "/app/audit", "audit", null)
      ]
    });
  }

  if (moduleKey === "audit") {
    const auditRows = auditSnapshot.rows || [];
    const summary = auditSnapshot.summary || {};
    const byEntity = summary.by_entity || [];
    const topEntity = byEntity[0];
    const aiActions = auditRows.filter((row) => String(row.entity || "").includes("AI") || String(row.action || "").includes("ai"));
    return result({
      feature,
      title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: `${summary.total_events || auditRows.length || 0} audit events are available. ${summary.events_today || 0} happened today, and ${topEntity ? `${topEntity.entity} is the dominant evidence stream.` : "Evidence volume is currently light."}`,
      severity: complianceRisks.length ? "Medium" : "Info",
      confidence: 0.78,
      metrics: [
        { label: "Events", value: summary.total_events || auditRows.length || 0 },
        { label: "Today", value: summary.events_today || 0 },
        { label: "AI actions", value: aiActions.length },
        { label: "Compliance risks", value: complianceRisks.length }
      ],
      evidence: [
        ...auditRows.slice(0, 4).map((row) => `${row.entity}: ${row.action}`),
        ...complianceRisks.slice(0, 1).map((risk) => `${risk.title}: ${risk.severity || "review"}`)
      ].slice(0, 5),
      recommendations: [
        buildRecommendation("Open audit evidence", "/app/audit", "audit", null),
        buildRecommendation("Review consent and document controls", "/app/candidates#candidate-directory", "candidate", null),
        buildRecommendation("Open compliance analytics", "/app/analytics#analytics-overview", "analytics", null)
      ]
    });
  }

  if (moduleKey === "command") {
    const highSla = aiInsights.sla_predictions?.filter((item) => item.risk === "High") || [];
    const riskyOffers = aiInsights.offer_predictions?.filter((item) => item.acceptance_risk !== "Low") || [];
    const largestStage = topBy(reports.byStage || [], (stage) => stage.count);
    if (actionKey === "critical-risks") {
      const riskCount = highSla.length + riskyOffers.length;
      return result({
        feature,
        title: "Urgent hiring risk queue",
        summary: riskCount
          ? `${riskCount} urgent hiring risks need an owner. Requisition SLA pressure is prioritized before offer follow-up and pipeline concentration.`
          : "No critical SLA or offer risk is currently dominant. Continue monitoring approval holds and stage aging.",
        severity: riskCount ? "High" : "Info",
        confidence: 0.84,
        metrics: [
          { label: "High SLA risks", value: highSla.length },
          { label: "Offer risks", value: riskyOffers.length },
          { label: "Largest stage", value: largestStage?.stage || "None" }
        ],
        evidence: [
          ...highSla.slice(0, 4).map((item) => `${item.req_code}: ${item.reason}`),
          ...riskyOffers.slice(0, 4).map((offer) => `${offer.candidate_name}: ${offer.reason}`),
          ...(largestStage ? [`${largestStage.stage}: ${largestStage.count} active applications`] : [])
        ].slice(0, 8),
        recommendations: [
          ...(highSla.length ? [buildRecommendation("Review SLA-risk requisitions", "/app/requisitions?filter=At%20Risk#requisition-workbench", "requisition", null)] : []),
          ...(riskyOffers.length ? [buildRecommendation("Review offer risks", "/app/offers#offer-ledger", "offer", null)] : []),
          ...(largestStage ? [buildRecommendation(`Open ${largestStage.stage} pipeline`, `/app/pipeline?stage=${encodeURIComponent(largestStage.stage)}#pipeline-board`, "pipeline_stage", null)] : [])
        ]
      });
    }
    return result({
      feature,
      title: actionKey === "daily-brief" ? "Daily hiring operations brief" : `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
      summary: highSla.length || riskyOffers.length
        ? `${highSla.length} requisition risks and ${riskyOffers.length} offer risks need operating attention. ${largestStage ? `${largestStage.stage} is the current pipeline concentration.` : ""}`.trim()
        : "No major cross-module anomaly is currently dominant in the command center.",
      severity: highSla.length || riskyOffers.length ? "High" : "Info",
      confidence: 0.81,
      metrics: [
        { label: "Open reqs", value: data.metrics?.open_requisitions || 0 },
        { label: "Active candidates", value: data.metrics?.active_candidates || 0 },
        { label: "Offer risks", value: riskyOffers.length },
        { label: "Largest stage", value: largestStage?.stage || "None" }
      ],
      evidence: [
        ...highSla.slice(0, 3).map((item) => `${item.req_code}: ${item.reason}`),
        ...riskyOffers.slice(0, 2).map((offer) => `${offer.candidate_name}: ${offer.reason}`)
      ].slice(0, 5),
      recommendations: [
        buildRecommendation("Open requisitions at risk", "/app/requisitions?filter=At%20Risk#requisition-workbench", "requisition", null),
        buildRecommendation("Open offer risk review", "/app/offers#offer-ledger", "offer", null),
        buildRecommendation("Open pipeline board", "/app/pipeline#pipeline-board", "pipeline_stage", null)
      ]
    });
  }

  const highSla = aiInsights.sla_predictions?.filter((item) => item.risk === "High") || [];
  return result({
    feature,
    title: `${moduleConfig.title}: ${actionKey.replaceAll("-", " ")}`,
    summary: highSla.length ? `${highSla.length} high-risk hiring items need leadership attention.` : "No high-risk hiring anomaly is currently dominant.",
    severity: highSla.length ? "High" : "Info",
    metrics: [
      { label: "Open reqs", value: data.metrics?.open_requisitions || 0 },
      { label: "Active candidates", value: data.metrics?.active_candidates || 0 },
      { label: "SLA risk", value: data.metrics?.sla_risk || 0 }
    ],
    evidence: highSla.slice(0, 5).map((item) => `${item.req_code}: ${item.reason}`),
    recommendations: [
      buildRecommendation("Open requisitions at risk", "/app/requisitions?filter=At%20Risk#requisition-workbench", "requisition", null),
      buildRecommendation("Open analytics", "/app/analytics#analytics-overview", "analytics", null)
    ]
  });
}
