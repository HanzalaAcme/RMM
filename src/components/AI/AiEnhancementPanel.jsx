import { useState } from "react";
import { BrainCircuit, Info, Loader2, Search, Sparkles } from "lucide-react";
import StructuredAiResult from "./StructuredAiResult.jsx";
import { api } from "../../services/api.js";
import { runModuleAi } from "../../services/staffApi.js";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function bestActionForQuestion(actions, question) {
  const terms = new Set(String(question).toLowerCase().match(/[a-z0-9]+/g) || []);
  return (actions || []).reduce((best, action) => {
    if (action.navigate || action.queueResumes) return best;
    const actionTerms = String(`${action.key || ""} ${action.label || ""} ${action.description || ""}`)
      .toLowerCase()
      .match(/[a-z0-9]+/g) || [];
    const score = actionTerms.reduce((total, term) => total + (terms.has(term) ? 1 : 0), 0);
    return score > best.score ? { action, score } : best;
  }, { action: null, score: -1 }).action;
}

function moduleAiConfig(moduleKey, { bootstrap, moduleData, detail }) {
  const reports = bootstrap?.reports || {};
  const aiInsights = moduleData?.["ai-insights"] || bootstrap?.aiInsights || {};
  const sources = reports.sources || [];
  const stageRows = reports.byStage || [];
  const highSla = aiInsights.sla_predictions?.filter((item) => item.risk === "High").length || 0;
  const offerRisks = aiInsights.offer_predictions?.filter((item) => item.acceptance_risk !== "Low").length || 0;
  const sourceLeader = sources.slice().sort((a, b) => Number(b.interview_rate || 0) - Number(a.interview_rate || 0))[0];
  const activeStage = stageRows.slice().sort((a, b) => Number(b.count || 0) - Number(a.count || 0))[0];
  const configs = {
    command: {
      eyebrow: "AI operating brief",
      title: "AI Hiring Operations Command",
      description: "Aggregates SLA pressure, source quality, offer risk, and compliance signals into an executive hiring brief.",
      metrics: [
        { label: "High SLA risks", value: highSla },
        { label: "Offer risks", value: offerRisks },
        { label: "Active candidates", value: bootstrap?.metrics?.active_candidates || 0 }
      ],
      suggestions: [
        highSla ? "Prioritize requisitions with aging pressure before healthy demand." : "No high SLA risks are dominating the workspace.",
        sourceLeader ? `${sourceLeader.source} is strongest by interview reach at ${sourceLeader.interview_rate}%.` : "Source quality appears after applications are created.",
        "Use analytics copilot for hiring, SLA, source, and compliance summaries."
      ],
      actions: [
        { key: "daily-brief", label: "Generate hiring brief", description: "Creates a leadership-ready summary of current hiring demand, risks, and next actions.", question: "Create an executive hiring operations brief from the current recruitment dashboard." },
        { key: "critical-risks", label: "Find urgent risks", description: "Scans SLA, offer, compliance, and pipeline risk to show what the owner should handle first.", question: "Which hiring risks need owner action first today?" }
      ]
    },
    requisitions: {
      eyebrow: "Requisition intelligence",
      title: "AI Requisition Architect",
      description: "Optimizes role demand, approval urgency, budget risk, required skills, and recommendation readiness.",
      metrics: [
        { label: "Open reqs", value: bootstrap?.metrics?.open_requisitions || 0 },
        { label: "SLA risks", value: bootstrap?.metrics?.sla_risk || 0 },
        { label: "Selected apps", value: detail?.applications?.length || 0 }
      ],
      suggestions: [
        detail ? `Selected ${detail.req_code}: refresh ranking after score or stage changes.` : "Select a requisition to expose role-specific AI context.",
        "Use JD optimization before publishing external postings.",
        "Check approval-route friction near target-start dates."
      ],
      actions: [
        { key: "risk", label: "Analyze req risk", description: "Reviews selected requisition pressure, applications, approval state, and SLA risk.", question: detail ? `Analyze hiring risk and next actions for requisition ${detail.req_code}.` : "Which requisitions are at SLA or approval risk?" },
        { label: "Improve JD", description: "Opens the JD optimizer to improve clarity, required skills, and bias-safe wording.", navigate: "/app/ai-insights#jd-optimizer", hint: "Opened the JD optimizer workspace." }
      ]
    },
    "job-postings": {
      eyebrow: "Publishing intelligence",
      title: "AI Sourcing and Posting Optimizer",
      description: "Suggests clearer job copy, localized channels, source tags, and publishing readiness checks.",
      metrics: [
        { label: "Postings", value: moduleData?.["job-postings"]?.postings?.length || 0 },
        { label: "Sources", value: sources.length },
        { label: "Best source", value: sourceLeader?.source || "Pending" }
      ],
      suggestions: [
        "Optimize job descriptions before posting to reduce biased wording and improve clarity.",
        "Compare interview rates before spending on external channels.",
        "Keep portal, referral, agency, LinkedIn, Bayt, and SharePoint tags clean."
      ],
      actions: [
        { key: "channel-recommendations", label: "Recommend channels", description: "Compares source quality and suggests where to publish or spend next.", question: "Which source channels should recruiters prioritize for current job postings?" },
        { label: "Optimize copy", description: "Opens the JD optimizer to rewrite posting copy for clarity and compliance.", navigate: "/app/ai-insights#jd-optimizer", hint: "Opened JD optimizer workspace." }
      ]
    },
    "applicant-portal": {
      eyebrow: "Applicant intake AI",
      title: "AI Application Intake Guard",
      description: "Supports resume parsing, duplicate detection, consent checks, and applicant-to-role matching after submission.",
      metrics: [
        { label: "Parsed CVs", value: aiInsights.readiness?.resume_parsing?.parsed_documents || 0 },
        { label: "Candidates", value: bootstrap?.metrics?.active_candidates || 0 },
        { label: "Consent", value: "On" }
      ],
      suggestions: [
        "Queue uploaded resumes for parsing after applicant form tests.",
        "Review duplicate controls before connecting the public career site.",
        "Keep protected fields excluded from matching and ranking."
      ],
      actions: [
        { label: "Queue resumes", description: "Queues uploaded CV documents for resume parsing and extraction.", queueResumes: true },
        { key: "completeness", label: "Review intake", description: "Checks applicant intake quality, duplicate controls, consent, and parsing readiness.", question: "Summarize applicant intake quality, duplicate controls, and resume parsing readiness." }
      ]
    },
    candidates: {
      eyebrow: "Candidate intelligence",
      title: "AI Talent Profile Intelligence",
      description: "Aggregates resume signals, skills, duplicate risks, application history, and semantic search suggestions.",
      metrics: [
        { label: "Profiles", value: moduleData?.candidates?.candidates?.length || 0 },
        { label: "Parsed CVs", value: aiInsights.readiness?.resume_parsing?.parsed_documents || 0 },
        { label: "Semantic", value: aiInsights.readiness?.semantic_search?.status || "Fallback" }
      ],
      suggestions: [
        "Use semantic search for skill-based discovery across roles.",
        "Review duplicate and consent status before outreach.",
        "Keep recruiter overrides auditable when AI recommendations are accepted."
      ],
      actions: [
        { label: "Semantic search", description: "Opens skill and intent-based search across candidate profiles.", navigate: "/app/ai-insights#semantic-search", hint: "Opened semantic candidate search." },
        { label: "Queue CVs", description: "Queues pending candidate resumes for parsing and profile enrichment.", queueResumes: true }
      ]
    },
    pipeline: {
      eyebrow: "Pipeline intelligence",
      title: "AI Pipeline Flow Optimizer",
      description: "Finds bottlenecks, stale stage movement, ranking opportunities, and next-best candidate actions.",
      metrics: [
        { label: "Applications", value: bootstrap?.metrics?.active_candidates || 0 },
        { label: "Largest stage", value: activeStage?.stage || "None" },
        { label: "Stage count", value: activeStage?.count || 0 }
      ],
      suggestions: [
        activeStage ? `${activeStage.stage} has the largest current volume.` : "Pipeline data appears after applications are active.",
        "Use explainable ranking before shortlisting high-volume requisitions.",
        "Look for candidates stuck before interview scheduling."
      ],
      actions: [
        { key: "bottlenecks", label: "Find bottlenecks", description: "Identifies the slowest or most crowded hiring stages and suggests actions.", question: "Where is the hiring pipeline bottleneck and what should recruiters do next?" },
        { label: "Open ranking", description: "Moves to requisitions where recruiters can run explainable candidate ranking.", navigate: "/app/requisitions#requisition-workbench", hint: "Select a requisition and run Rank." }
      ]
    },
    planner: {
      eyebrow: "Planner intelligence",
      title: "AI Recruitment Planner Assistant",
      description: "Aggregates task load, meeting pressure, calendar risk, interview scheduling gaps, and offer expiry timing.",
      metrics: [
        { label: "Open tasks", value: bootstrap?.plannerSummary?.open_tasks || 0 },
        { label: "Meetings today", value: bootstrap?.plannerSummary?.meetings_today || 0 },
        { label: "Scheduling gaps", value: bootstrap?.plannerSummary?.interviews_awaiting_scheduling || 0 }
      ],
      suggestions: [
        "Review overdue planner tasks before new requisition activity.",
        "Schedule high-priority interview recommendations only after recruiter confirmation.",
        "Use offer expiry and pre-boarding deadlines to protect joining readiness."
      ],
      actions: [
        { key: "weekly-plan", label: "Plan the week", description: "Summarizes task pressure, meetings, interviews awaiting scheduling, and offer expiry risk.", question: "Create a recruitment planner brief for this week." },
        { key: "scheduling-risks", label: "Find scheduling risks", description: "Highlights unscheduled high-priority interviews, overdue tasks, and calendar conflicts.", question: "Which planner items create the biggest hiring scheduling risk?" }
      ]
    }
  };
  const shared = {
    interviews: {
      title: "AI Interview Intelligence",
      description: "Improves scheduling, feedback follow-up, scorecard quality, and interview readiness.",
      metrics: [
        { label: "Interviews", value: moduleData?.interviews?.interviews?.length || 0 },
        { label: "Feedback due", value: aiInsights.screening_queue?.pending_interview_feedback || 0 },
        { label: "Provider", value: "Graph" }
      ],
      suggestions: ["Prioritize scorecards with missing feedback.", "Draft interview reminders and panel nudges.", "Keep criteria tied to role skills, not protected attributes."],
      actions: [
        { key: "feedback-quality", label: "Find feedback gaps", description: "Lists interviews with missing or incomplete panel feedback.", question: "Which interview feedback gaps need recruiter action?" },
        { key: "slot-recommendations", label: "Check scheduling risk", description: "Finds interviews waiting for scheduling or at risk of delay.", question: "Which interviews need scheduling action first?" },
        { key: "scorecard-review", label: "Review scorecards", description: "Checks scorecard completeness and inconsistent panel decisions.", question: "Which scorecards need quality review?" }
      ]
    },
    offers: {
      title: "AI Offer Decision Support",
      description: "Flags compensation variance, approval friction, acceptance risk, and signature follow-up opportunities.",
      metrics: [
        { label: "Offers", value: moduleData?.offers?.offers?.length || 0 },
        { label: "Risk offers", value: offerRisks },
        { label: "Acceptance", value: `${bootstrap?.metrics?.offer_acceptance || 0}%` }
      ],
      suggestions: ["Review variance before sending signature envelopes.", "Draft offer expiry and follow-up messages.", "Escalate pending finance approvals on high-fit candidates."],
      actions: [
        { key: "acceptance-risk", label: "Predict acceptance risk", description: "Prioritizes offers with visible acceptance risk signals.", question: "Which offers have the highest acceptance risk?" },
        { key: "approval-friction", label: "Find approval holds", description: "Finds offers delayed by finance or management approval.", question: "Which offers are blocked by approvals?" },
        { key: "expiry-risk", label: "Check expiry risk", description: "Identifies offers needing immediate follow-up before expiry.", question: "Which offers are closest to expiry without a decision?" }
      ]
    },
    preboarding: {
      title: "AI Joining Readiness Coordinator",
      description: "Aggregates task ownership, due dates, document readiness, background checks, and joining blockers.",
      metrics: [
        { label: "Tasks", value: moduleData?.preboarding?.tasks?.length || 0 },
        { label: "Open", value: moduleData?.preboarding?.tasks?.filter((task) => task.status !== "Completed").length || 0 },
        { label: "Owners", value: moduleData?.preboarding?.onboarding_policy?.owner_matrix?.length || 0 }
      ],
      suggestions: ["Prioritize visa, background, payroll, and IT tasks near due date.", "Draft reminders for owners with overdue tasks.", "Keep document evidence attached for audit readiness."],
      actions: [
        { key: "readiness", label: "Check joining readiness", description: "Summarizes completion and ownership across joining tasks.", question: "Who is not ready to join and why?" },
        { key: "missing-documents", label: "Find missing documents", description: "Identifies candidates whose required evidence is incomplete.", question: "Which joining documents are missing?" },
        { key: "delay-prediction", label: "Predict delays", description: "Finds overdue or near-due tasks that threaten joining dates.", question: "Which pre-boarding cases are most likely to be delayed?" }
      ]
    },
    agencies: {
      title: "AI Agency Performance Analyst",
      description: "Compares partner quality, SLA adherence, shortlist rates, and fee exposure.",
      metrics: [
        { label: "Partners", value: moduleData?.agencies?.agencies?.length || 0 },
        { label: "Predictions", value: aiInsights.agency_predictions?.length || 0 },
        { label: "Top source", value: sourceLeader?.source || "Pending" }
      ],
      suggestions: ["Compare agency shortlist rates before opening new supplier demand.", "Trigger SLA follow-ups when submissions age.", "Review fee exposure before duplicate agency submissions."],
      actions: [
        { key: "quality", label: "Compare agency quality", description: "Ranks agencies by visible submission and shortlist quality.", question: "Which agencies provide the strongest candidate quality?" },
        { key: "sla-breach", label: "Find SLA breaches", description: "Finds partner submissions and follow-ups outside expected SLA.", question: "Which agencies need an SLA follow-up?" },
        { key: "fee-efficiency", label: "Review fee efficiency", description: "Compares visible partner output with fee exposure.", question: "Where is agency spend least efficient?" }
      ]
    },
    "talent-pools": {
      title: "AI Talent Rediscovery Engine",
      description: "Suggests skill-based pools, campaign audiences, consent-safe outreach, and warm-candidate rediscovery.",
      metrics: [
        { label: "Pools", value: moduleData?.["talent-pools"]?.pools?.length || 0 },
        { label: "Segments", value: moduleData?.["talent-pools"]?.suggested_segments?.length || 0 },
        { label: "Candidates", value: bootstrap?.metrics?.active_candidates || 0 }
      ],
      suggestions: ["Create pools from skill density, not protected data.", "Use semantic search to rediscover warm candidates.", "Check consent before outreach campaigns."],
      actions: [
        { key: "suggested-pools", label: "Suggest talent pools", description: "Builds consent-safe pool ideas from current skill density.", question: "What skill-based talent pools should recruiters create?" },
        { key: "rediscovery", label: "Find rediscovery candidates", description: "Surfaces existing profiles suitable for renewed recruiter review.", question: "Which existing candidates should be rediscovered?" },
        { key: "consent-eligibility", label: "Check outreach consent", description: "Checks whether pool members are eligible for outreach.", question: "Which talent-pool profiles need consent review?" }
      ]
    },
    analytics: {
      title: "AI Recruitment Analytics Copilot",
      description: "Turns funnel, source, agency, SLA, and offer data into operational recommendations.",
      metrics: [
        { label: "Sources", value: sources.length },
        { label: "Top source", value: sourceLeader?.source || "Pending" },
        { label: "SLA risks", value: highSla }
      ],
      suggestions: ["Ask for weekly funnel summaries and next actions.", "Separate source volume from source quality.", "Compare interview rate and average score before channel spend."],
      actions: [
        { key: "funnel-root-cause", label: "Explain funnel losses", description: "Finds the stages contributing most to pipeline loss or delay.", question: "What is driving current funnel loss?" },
        { key: "source-roi", label: "Compare source quality", description: "Compares sources using interview reach rather than volume alone.", question: "Which candidate sources produce the best quality?" },
        { key: "executive-narrative", label: "Create analytics brief", description: "Creates a concise leadership narrative from current KPIs.", question: "Summarize current recruitment performance for leadership." }
      ]
    },
    integrations: {
      title: "AI Integration Readiness Advisor",
      description: "Maps provider readiness to feature impact across parsing, email, signatures, database, and job boards.",
      metrics: [
        { label: "Providers", value: moduleData?.integrations?.providers?.length || 0 },
        { label: "Bedrock", value: moduleData?.integrations?.runtime?.bedrock?.configured ? "On" : "Setup" },
        { label: "Email", value: moduleData?.integrations?.runtime?.email?.configured ? "On" : "Setup" }
      ],
      suggestions: ["Connect production providers before enterprise installation.", "Keep flags disabled until adapters are tested.", "Monitor provider call logs for failed AI, email, and signature workflows."],
      actions: [
        { key: "provider-health", label: "Check provider health", description: "Separates connected, sandbox, mock, degraded and unconfigured providers.", question: "Which provider integrations are unhealthy?" },
        { key: "failure-impact", label: "Map failure impact", description: "Shows which recruitment workflows are affected by provider gaps.", question: "What business workflows are affected by integration failures?" },
        { key: "configuration-readiness", label: "Review go-live readiness", description: "Checks configuration readiness without claiming unavailable capabilities.", question: "What integrations remain before enterprise go-live?" }
      ]
    },
    admin: {
      title: "AI Governance and Configuration Advisor",
      description: "Reviews feature flags, scoring weights, approval policy, role scope, and audit readiness.",
      metrics: [
        { label: "Flags", value: moduleData?.admin?.flags?.length || 0 },
        { label: "Departments", value: moduleData?.admin?.master_data?.departments?.length || 0 },
        { label: "Users", value: moduleData?.admin?.master_data?.users?.length || 0 }
      ],
      suggestions: ["Review scoring weights before production hiring decisions.", "Keep auto-rejection disabled.", "Validate role access and audit trails before real applicant data."],
      actions: [
        { key: "permission-risk", label: "Audit role access", description: "Reviews role scope and highlights access-governance risks.", question: "Which role or permission settings need review?" },
        { key: "scoring-simulation", label: "Review scoring policy", description: "Checks scoring configuration and human-review safeguards.", question: "Are scoring weights and safeguards production ready?" },
        { key: "feature-flags", label: "Check feature flags", description: "Finds enabled features whose providers or controls are not ready.", question: "Which feature flags conflict with provider readiness?" }
      ]
    },
    audit: {
      title: "AI Compliance Evidence Analyst",
      description: "Aggregates activity history into compliance signals, actor traceability, and evidence readiness.",
      metrics: [
        { label: "Audit rows", value: bootstrap?.audit?.length || 0 },
        { label: "Compliance", value: aiInsights.compliance_risks?.length || 0 },
        { label: "PII controls", value: "On" }
      ],
      suggestions: ["Review AI actions with provider logs and audit entries.", "Confirm consent before communication and document processing.", "Export evidence before compliance reviews."],
      actions: [
        { key: "audit-anomalies", label: "Find audit anomalies", description: "Finds unusual or incomplete activity evidence for review.", question: "Which audit events require investigation?" },
        { key: "evidence-completeness", label: "Check evidence coverage", description: "Checks whether key recruitment decisions have traceable evidence.", question: "Which workflow decisions lack complete audit evidence?" },
        { key: "consent-retention-risk", label: "Review consent risk", description: "Surfaces consent and retention controls needing review.", question: "Where are consent or retention risks visible?" }
      ]
    }
  };
  if (shared[moduleKey]) {
    const config = shared[moduleKey];
    return {
      eyebrow: "Module AI aggregation",
      title: config.title,
      description: config.description,
      metrics: config.metrics,
      suggestions: config.suggestions,
      actions: config.actions
    };
  }
  return configs[moduleKey] || configs.command;
}

function sidecarActionPreview(action, { moduleKey, config, bootstrap, moduleData, detail }) {
  const aiInsights = moduleData?.["ai-insights"] || bootstrap?.aiInsights || {};
  const sources = bootstrap?.reports?.sources || [];
  const stages = bootstrap?.reports?.byStage || [];
  const highSla = aiInsights.sla_predictions?.filter((item) => item.risk === "High") || [];
  const offerRisks = aiInsights.offer_predictions?.filter((item) => item.acceptance_risk !== "Low") || [];
  const topSource = sources.slice().sort((a, b) => Number(b.interview_rate || 0) - Number(a.interview_rate || 0))[0];
  const largestStage = stages.slice().sort((a, b) => Number(b.count || 0) - Number(a.count || 0))[0];
  const baseHighlights = config.metrics.map((metric) => `${metric.label}: ${metric.value}`);

  if (action.label === "Generate hiring brief") {
    return {
      title: "Hiring brief generated",
      answer: `Current hiring demand has ${bootstrap?.metrics?.open_requisitions || 0} open requisitions, ${bootstrap?.metrics?.pending_approvals || 0} pending approvals, and ${bootstrap?.metrics?.active_candidates || 0} active candidates. Owners should focus first on approval holds, SLA pressure, and source quality.`,
      highlights: [
        `${highSla.length} high SLA risks need review`,
        topSource ? `${topSource.source} is leading by interview reach at ${topSource.interview_rate}%` : "Source quality will appear once applications are active",
        largestStage ? `${largestStage.stage} has the largest current pipeline volume (${largestStage.count})` : "Pipeline stage data is currently light"
      ],
      recommended_actions: ["Review at-risk requisitions before healthy demand", "Use CV optimizer for high-volume roles", "Send approval nudges where requisitions or offers are pending"]
    };
  }

  if (action.label === "Find urgent risks") {
    return {
      title: "Urgent risk scan",
      answer: highSla.length || offerRisks.length
        ? "The highest priority risks are roles consuming SLA time and offers with acceptance or approval friction."
        : "No critical SLA or offer risks are dominating the current workspace. Keep monitoring pending approvals and stage bottlenecks.",
      highlights: [
        `${highSla.length} high SLA risk requisitions`,
        `${offerRisks.length} offer acceptance risks`,
        `${aiInsights.compliance_risks?.length || 0} compliance risk classes`
      ],
      recommended_actions: ["Open SLA risk roles first", "Review compensation variance before signature", "Confirm consent before outreach or document processing"]
    };
  }

  if (action.label === "Analyze req risk" && detail) {
    return {
      title: `Risk analysis for ${detail.req_code}`,
      answer: `${detail.title} is ${detail.sla_health || "being monitored"} with ${detail.submitted_candidates || 0} submitted candidates and ${detail.pending_approvals || 0} pending approval steps.`,
      highlights: [`Stage coverage: ${Object.entries(detail.stage_counts || {}).map(([stage, count]) => `${stage} ${count}`).join(", ") || "No active stages"}`, `${detail.days_open || 0}/${detail.sla_days || 0} SLA days consumed`, `${detail.applications?.length || 0} applications loaded in detail`],
      recommended_actions: ["Resolve pending approvals before publishing delays build", "Run role-specific CV optimizer after new applications arrive", "Refresh source channels if applicant volume is low"]
    };
  }

  return {
    title: `${action.label} ready`,
    answer: action.question || action.description || `AI guidance for ${config.title} is ready from the current SQL snapshot.`,
    highlights: baseHighlights,
    recommended_actions: config.suggestions.slice(0, 3)
  };
}

function InfoTooltip({ text }) {
  return (
    <span className="info-tooltip" aria-label={text}>
      <Info size={14} />
      <span className="info-tooltip-card" role="tooltip">{text}</span>
    </span>
  );
}

function recommendationActionDetail(item) {
  const normalized = String(item || "").toLowerCase();
  if (normalized.includes("at-risk") || normalized.includes("sla risk")) {
    return "Open the requisition list, filter by SLA risk, and handle roles closest to SLA breach before healthy demand.";
  }
  if (normalized.includes("cv optimizer")) {
    return "Open AI Insights, choose the high-volume job role, adjust recruitment scoring parameters, then analyze best CVs.";
  }
  if (normalized.includes("approval nudge") || normalized.includes("pending")) {
    return "Review pending requisition and offer approvals, then send the relevant manager or finance follow-up.";
  }
  if (normalized.includes("compensation")) {
    return "Check offer variance against budget before sending a signature envelope or candidate follow-up.";
  }
  if (normalized.includes("consent")) {
    return "Confirm consent and document-processing status before sending outreach or queueing resume parsing.";
  }
  return "Use this as the next recruitment action for the selected AI brief.";
}

function formatActionDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function focusRouteTarget(route) {
  const hash = String(route || "").split("#")[1];
  if (!hash) return;
  let attempts = 0;
  function focusTarget() {
    const target = document.getElementById(hash);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      target.focus({ preventScroll: true });
      return;
    }
    attempts += 1;
    if (attempts < 12) window.setTimeout(focusTarget, 60);
  }
  window.setTimeout(focusTarget, 0);
}

function safeItems(values) {
  return Array.isArray(values) ? values : [];
}

function resultRows(items, mapper) {
  return safeItems(items).slice(0, 6).map(mapper);
}

function percentage(value, total) {
  const safeTotal = Math.max(1, Number(total || 0));
  return Math.max(0, Math.round((Number(value || 0) / safeTotal) * 100));
}

function stagePressureSummary(stageCounts) {
  return Object.entries(stageCounts || {})
    .filter(([, count]) => Number(count || 0) > 0)
    .sort((a, b) => Number(b[1] || 0) - Number(a[1] || 0));
}

function buildRequisitionRiskActions(detail, { pendingApprovals, applications, interviews, offers, stagePressure, slaUsed }) {
  const actions = [];
  if (pendingApprovals > 0) {
    actions.push(`Escalate the ${pendingApprovals} pending approval step${pendingApprovals === 1 ? "" : "s"} so the role can move without owner delay.`);
  }
  if (!applications.length) {
    actions.push("Refresh the job description and publishing channels immediately because the role has no active application coverage.");
  }
  if (applications.length && !interviews.length) {
    actions.push("Run shortlist review and recruiter screening within the next working cycle because applications are not converting into interviews yet.");
  }
  if (interviews.length && !offers.length) {
    actions.push("Review interview scorecards and decision latency so qualified candidates can move into offer discussion faster.");
  }
  if (stagePressure[0]?.[0] === "Applied" || stagePressure[0]?.[0] === "Screening") {
    actions.push(`Reduce the ${stagePressure[0][0]} backlog first, because it currently holds the highest pipeline concentration.`);
  }
  if (slaUsed >= 100) {
    actions.push("Treat this requisition as an immediate recovery case because the role has already consumed its full SLA window.");
  } else if (slaUsed >= 85) {
    actions.push("Move this role into daily recruiter review until the SLA pressure drops below the final warning band.");
  }
  if (!actions.length) {
    actions.push("Keep the role on active watch, rerun ranking after each candidate movement, and review SLA drift in the next recruiter stand-up.");
  }
  return actions;
}

function buildRequisitionRiskWorkspace(detail, workspaceRoute) {
  const applications = safeItems(detail?.applications);
  const approvals = safeItems(detail?.approvals);
  const interviews = safeItems(detail?.interviews);
  const offers = safeItems(detail?.offers);
  const preboarding = safeItems(detail?.preboarding);
  const stagePressure = stagePressureSummary(detail?.stage_counts);
  const pendingApprovals = approvals.filter((approval) => approval.status === "Pending").length || Number(detail?.pending_approvals || 0);
  const daysOpen = Number(detail?.days_open || 0);
  const slaDays = Math.max(1, Number(detail?.sla_days || 0));
  const slaUsed = percentage(daysOpen, slaDays);
  const topStage = stagePressure[0];
  const riskReasons = [];

  if (slaUsed >= 100) {
    riskReasons.push(`The requisition has consumed ${daysOpen} of ${slaDays} SLA days, so it is already beyond the target hiring window.`);
  } else if (slaUsed >= 85) {
    riskReasons.push(`The requisition has used ${slaUsed}% of its SLA window, which puts it into the final response band before breach.`);
  } else {
    riskReasons.push(`The requisition has used ${slaUsed}% of its SLA window, which is above the early at-risk threshold used by the command center.`);
  }

  if (pendingApprovals > 0) {
    riskReasons.push(`${pendingApprovals} approval step${pendingApprovals === 1 ? "" : "s"} are still pending, which increases latency before downstream hiring movement.`);
  }
  if (!applications.length) {
    riskReasons.push("No submitted applications are visible yet, so the role has no live pipeline coverage.");
  } else if (!interviews.length) {
    riskReasons.push(`${applications.length} application${applications.length === 1 ? "" : "s"} exist, but none have moved into interview yet.`);
  } else if (!offers.length && slaUsed >= 75) {
    riskReasons.push(`${interviews.length} interview${interviews.length === 1 ? "" : "s"} have happened, but no offer has been created while the SLA clock is already elevated.`);
  }
  if (topStage) {
    riskReasons.push(`The heaviest stage concentration is ${topStage[0]} with ${topStage[1]} candidate${topStage[1] === 1 ? "" : "s"}, which is the current workflow bottleneck.`);
  }

  const actions = buildRequisitionRiskActions(detail, { pendingApprovals, applications, interviews, offers, stagePressure, slaUsed });
  const detailRoute = detail?.id ? `/app/requisitions/${detail.id}` : null;

  return {
    title: `${detail.req_code} risk deep-dive`,
    badge: `${slaUsed}% SLA used`,
    summary: `${detail.title} is flagged because time pressure, approvals, and pipeline depth together indicate slower-than-target hiring progress.`,
    metrics: [
      { label: "SLA clock", value: `${daysOpen}/${slaDays}d` },
      { label: "Pending approvals", value: pendingApprovals },
      { label: "Applications", value: applications.length },
      { label: "Interviews", value: interviews.length }
    ],
    facts: [
      { label: "Current state", value: detail.sla_health || detail.status || "Open" },
      { label: "Location", value: `${detail.city || "City not set"}, ${detail.country || "Country not set"}` },
      { label: "Hiring manager", value: detail.hiring_manager || "Not assigned" },
      { label: "Recruiter", value: detail.recruiter || "Not assigned" },
      { label: "Target start", value: formatActionDate(detail.target_start_date) },
      { label: "Openings", value: `${detail.openings || detail.headcount || 0}` },
      { label: "Top bottleneck", value: topStage ? `${topStage[0]} (${topStage[1]})` : "No active candidate stage yet" },
      { label: "Offer progress", value: offers.length ? `${offers.length} offer(s) created` : "No offers created yet" }
    ],
    sections: [
      {
        title: "Why this requisition is at risk",
        items: riskReasons
      },
      {
        title: "How the risk was calculated",
        items: [
          `SLA utilization = ${daysOpen} days open / ${slaDays} SLA days = ${slaUsed}%.`,
          `Approval pressure = ${pendingApprovals} pending approval step${pendingApprovals === 1 ? "" : "s"}.`,
          `Pipeline coverage = ${applications.length} application${applications.length === 1 ? "" : "s"}, ${interviews.length} interview${interviews.length === 1 ? "" : "s"}, ${offers.length} offer${offers.length === 1 ? "" : "s"}.`,
          topStage
            ? `Workflow concentration = ${topStage[0]} is the largest active stage with ${topStage[1]} candidate${topStage[1] === 1 ? "" : "s"}.`
            : "Workflow concentration = no active stage volume is visible yet.",
          preboarding.length
            ? `Joining readiness signal = ${preboarding.length} pre-boarding task${preboarding.length === 1 ? "" : "s"} already exist for downstream movement.`
            : "Joining readiness signal = no downstream pre-boarding tasks have started yet."
        ]
      },
      {
        title: "Optimized future course of action",
        items: actions
      }
    ],
    route: workspaceRoute || "/app/requisitions?filter=At%20Risk#requisition-workbench",
    route_label: "Open at-risk workspace",
    detail_route: detailRoute,
    detail_route_label: "Open requisition record"
  };
}

function buildGenericModuleWorkspace({ title, badge, summary, metrics = [], facts = [], reasons = [], actions = [], detailRoute = null, detailRouteLabel = "Open record", workspaceRoute = null, workspaceRouteLabel = "Open workspace" }) {
  return {
    title,
    badge,
    summary,
    metrics,
    facts,
    sections: [
      reasons.length ? { title: "Why AI surfaced this record", items: reasons } : null,
      actions.length ? { title: "Recommended next steps", items: actions } : null
    ].filter(Boolean),
    detail_route: detailRoute,
    detail_route_label: detailRouteLabel,
    route: workspaceRoute,
    route_label: workspaceRouteLabel
  };
}

async function resolveAiResultRowDetail(item, row, actionResult, { detail }) {
  const text = String(item || "").toLowerCase();
  if ((actionResult?.kind === "requisition-risk-list" || text.includes("risk") || text.includes("sla")) && Number(row?.requisition_id || 0) > 0) {
    const requisitionId = Number(row.requisition_id);
    const liveDetail = detail?.id === requisitionId ? detail : await api(`/api/requisitions/${requisitionId}`);
    if (!liveDetail) {
      throw new Error("The requisition detail could not be loaded.");
    }
    return buildRequisitionRiskWorkspace(liveDetail, actionResult?.route);
  }
  if (row?.entity_type === "interview") {
    return buildGenericModuleWorkspace({
      title: `${row.title} interview deep-dive`,
      badge: row.status?.split(" - ")?.[0] || "Interview",
      summary: `${row.title} is currently in the interview action queue for ${row.meta || "the selected requisition"} and should be reviewed inside the interview workspace.`,
      metrics: [
        { label: "Queue", value: "Interview action" },
        { label: "Status", value: row.status?.split(" - ")?.[0] || "Scheduled" },
        { label: "When", value: row.status?.split(" - ")?.slice(1).join(" - ") || "Not set" }
      ],
      facts: [
        { label: "Candidate", value: row.title },
        { label: "Interview context", value: row.meta || "Interview record" },
        { label: "Current state", value: row.status || "Pending review" }
      ],
      reasons: [
        "The interview is still scheduled or awaiting feedback, so recruiter attention is needed before the next pipeline decision.",
        "The AI queue is prioritizing records where schedule timing or panel follow-up can affect time-to-fill."
      ],
      actions: [
        "Open the interview record to review schedule details, panel context, and current outcome state.",
        "Update feedback status quickly if the panel has already completed the interview."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "job_posting") {
    return buildGenericModuleWorkspace({
      title: `${row.title} posting deep-dive`,
      badge: row.status || "Posting",
      summary: `${row.title} is part of the publishing intelligence queue and should be reviewed for channel readiness, freshness, and source performance.`,
      metrics: [
        { label: "Posting state", value: row.status || "Unknown" },
        { label: "Publishing lane", value: row.meta?.split(" - ")?.[0] || "Channel" },
        { label: "Locale/location", value: row.meta?.split(" - ")?.slice(1).join(" - ") || "Not set" }
      ],
      facts: [
        { label: "Posting", value: row.title },
        { label: "Channel and market", value: row.meta || "Posting context" },
        { label: "Current status", value: row.status || "Review needed" }
      ],
      reasons: [
        "The AI posting optimizer surfaced this role because its publishing state or channel placement needs recruiter review.",
        "Posting quality and freshness directly affect applicant flow and downstream interview conversion."
      ],
      actions: [
        "Open the posting record to review source tags, locale, publish status, and linked requisition context.",
        "Use the JD optimizer if the role needs stronger copy before more channel spend."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "offer") {
    return buildGenericModuleWorkspace({
      title: `${row.title} offer deep-dive`,
      badge: row.status?.split(" - ")?.[0] || "Offer",
      summary: `${row.title} was surfaced because offer status, approval friction, or compensation variance needs closer owner review.`,
      metrics: [
        { label: "Offer state", value: row.status?.split(" - ")?.[0] || "Pending" },
        { label: "Variance / risk", value: row.status?.split(" - ")?.slice(1).join(" - ") || "Not set" },
        { label: "Expiry context", value: row.meta || "Not set" }
      ],
      facts: [
        { label: "Offer", value: row.title },
        { label: "Timing", value: row.meta || "Offer record" },
        { label: "Risk signal", value: row.status || "Review needed" }
      ],
      reasons: [
        "The AI offer support layer surfaces records where variance, pending approvals, or expiry timing can affect acceptance confidence.",
        "Offer issues usually need finance or recruiter follow-up before signature."
      ],
      actions: [
        "Open the offer record to inspect approvals, variance, and signature readiness.",
        "Confirm the compensation story before candidate follow-up or sending signature requests."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "candidate") {
    return buildGenericModuleWorkspace({
      title: `${row.title} candidate deep-dive`,
      badge: row.status || "Candidate",
      summary: `${row.title} was surfaced from the talent intelligence flow because profile quality, consent state, or application relevance needs review.`,
      metrics: [
        { label: "Candidate state", value: row.status || "Active" },
        { label: "Talent context", value: row.meta || "Candidate profile" }
      ],
      facts: [
        { label: "Candidate", value: row.title },
        { label: "Profile context", value: row.meta || "Profile detail" },
        { label: "Attention needed", value: row.status || "Review" }
      ],
      reasons: [
        "The AI candidate layer surfaces profiles that matter for semantic search, consent checks, or shortlist readiness.",
        "Reviewing these profiles early improves matching quality and avoids downstream compliance friction."
      ],
      actions: [
        "Open the candidate record to inspect experience, skills, duplicate signals, and active applications.",
        "If the issue is completeness, update profile and consent status before outreach."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "preboarding_task") {
    return buildGenericModuleWorkspace({
      title: `${row.title} pre-boarding deep-dive`,
      badge: row.status?.split(" - ")?.[0] || "Task",
      summary: `${row.title} appears in the pre-boarding queue because task ownership or due-date pressure needs action before joining readiness slips.`,
      metrics: [
        { label: "Owner / due", value: row.status || "Not set" },
        { label: "Task", value: row.meta || "Pre-boarding requirement" }
      ],
      facts: [
        { label: "Candidate", value: row.title },
        { label: "Requirement", value: row.meta || "Joining task" },
        { label: "Current state", value: row.status || "Pending" }
      ],
      reasons: [
        "The AI pre-boarding coordinator surfaces open tasks when ownership and due dates can affect joining readiness.",
        "These records matter most when documents, payroll, visa, or access dependencies are still open."
      ],
      actions: [
        "Open the pre-boarding record to review the candidate checklist and owner-specific requirement status.",
        "Follow up with the listed owner before the due-date pressure increases."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "application") {
    return buildGenericModuleWorkspace({
      title: `${row.title} pipeline deep-dive`,
      badge: row.status?.split(" - ")?.[0] || "Pipeline",
      summary: `${row.title} is part of the pipeline pressure analysis and should be reviewed for stage progression, match quality, and next-step readiness.`,
      metrics: [
        { label: "Pipeline state", value: row.status?.split(" - ")?.[0] || "Stage review" },
        { label: "Match / state", value: row.status?.split(" - ")?.slice(1).join(" - ") || "Not set" }
      ],
      facts: [
        { label: "Candidate", value: row.title },
        { label: "Application context", value: row.meta || "Pipeline record" },
        { label: "Current state", value: row.status || "Review" }
      ],
      reasons: [
        "The AI pipeline module surfaced this application because stage pressure or candidate-fit flow needs recruiter attention.",
        "Pipeline drag usually comes from stage concentration, stale movement, or missing next-step decisions."
      ],
      actions: [
        "Open the application record to inspect full pipeline detail and allowed transitions.",
        "Advance or hold the application based on recruiter review and interview readiness."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "agency") {
    return buildGenericModuleWorkspace({
      title: `${row.title} agency deep-dive`,
      badge: row.status || "Agency",
      summary: `${row.title} was surfaced for agency-quality review based on shortlist yield and current partner performance context.`,
      metrics: [
        { label: "Agency signal", value: row.status || "Review" },
        { label: "Commercial context", value: row.meta || "Agency record" }
      ],
      facts: [
        { label: "Agency", value: row.title },
        { label: "Contract context", value: row.meta || "Partner" },
        { label: "Performance signal", value: row.status || "Needs review" }
      ],
      reasons: [
        "The AI agency module surfaces partners with weaker shortlist quality or supplier attention needs.",
        "Partner performance affects source quality, recruiter throughput, and fee efficiency."
      ],
      actions: [
        "Open the agency record to inspect SLA, assignments, submissions, and fee model context.",
        "Decide whether to follow up, rebalance demand, or review supplier quality."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "provider") {
    return buildGenericModuleWorkspace({
      title: `${row.title} provider deep-dive`,
      badge: row.status || "Provider",
      summary: `${row.title} was surfaced by the integrations advisor because readiness, credentials, or runtime health needs review before enterprise use.`,
      metrics: [
        { label: "Provider state", value: row.status || "Review" },
        { label: "Category", value: row.meta || "Integration provider" }
      ],
      facts: [
        { label: "Provider", value: row.title },
        { label: "Category / mode", value: row.meta || "Provider" },
        { label: "Readiness signal", value: row.status || "Needs review" }
      ],
      reasons: [
        "The AI integrations module surfaces providers that are not fully production-ready or require credentials and validation.",
        "Provider readiness affects AI, messaging, signatures, and other downstream automation."
      ],
      actions: [
        "Open the provider record to inspect readiness, flags, and runtime configuration details.",
        "Resolve credential or validation gaps before turning the provider on for live enterprise use."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.entity_type === "talent_pool") {
    return buildGenericModuleWorkspace({
      title: `${row.title} talent-pool deep-dive`,
      badge: row.status || "Talent pool",
      summary: `${row.title} was surfaced because it is relevant for rediscovery, skill grouping, or campaign planning.`,
      metrics: [
        { label: "Pool state", value: row.status || "Pool review" },
        { label: "Membership", value: row.meta || "Talent pool" }
      ],
      facts: [
        { label: "Pool", value: row.title },
        { label: "Membership context", value: row.meta || "Talent pool detail" },
        { label: "Campaign signal", value: row.status || "Review" }
      ],
      reasons: [
        "The AI rediscovery layer surfaced this pool because it can support targeted sourcing and warm-candidate outreach.",
        "Skill-based pools help recruiters act on existing talent before opening more external demand."
      ],
      actions: [
        "Open the pool record to inspect members, segments, and recent campaigns.",
        "Use it for rediscovery or campaign planning if the role mix fits current demand."
      ],
      detailRoute: row.route,
      workspaceRoute: actionResult?.route
    });
  }
  if (row?.detail) return row.detail;
  if (row?.route) {
    return {
      title: row.title,
      summary: row.meta || "Open the related record for more detail.",
      sections: [
        {
          title: "Next action",
          items: [row.status || "Open the linked workspace for the full record."]
        }
      ],
      detail_route: row.route,
      detail_route_label: "Open related record"
    };
  }
  return null;
}

async function resolveAiRecommendationAction(item, structured, route, { moduleKey, bootstrap, moduleData, detail }) {
  const text = String(item || "").toLowerCase();
  const aiInsights = moduleData?.["ai-insights"] || bootstrap?.aiInsights || {};
  const requisitions = safeItems(bootstrap?.requisitions);
  const offers = safeItems(moduleData?.offers?.offers);
  const candidates = safeItems(moduleData?.candidates?.candidates);
  const tasks = safeItems(moduleData?.preboarding?.tasks);
  const interviews = safeItems(moduleData?.interviews?.interviews);
  const postings = safeItems(moduleData?.["job-postings"]?.postings);
  const agencies = safeItems(moduleData?.agencies?.agencies);
  const providers = safeItems(moduleData?.integrations?.readiness?.length ? moduleData.integrations.readiness : moduleData?.integrations?.providers);
  const pipelineCards = safeItems(moduleData?.pipeline?.columns).flatMap((column) => safeItems(column.cards).map((card) => ({ ...card, stage: column.stage })));
  const stageRows = safeItems(bootstrap?.reports?.byStage);
  const sourceRows = safeItems(bootstrap?.reports?.sources);
  const talentPools = moduleData?.["talent-pools"] || {};
  const auditRows = safeItems(bootstrap?.audit);
  const adminFlags = safeItems(moduleData?.admin?.flags);
  const entityId = Number(structured?.entity_id || 0);

  if (text.includes("parsing queue") || (text.includes("queue") && (text.includes("cv") || text.includes("resume")))) {
    const queued = await api("/api/ai-insights/resume-parsing/queue", { method: "POST", body: JSON.stringify({}) });
    return {
      title: "Resume parsing queue updated",
      badge: `${queued.queued || 0} queued`,
      detail: " Queued pending resumes for parsing and profile enrichment using the configured local/provider pipeline.",
      summary: queued.queue_mode === "review"
        ? `No pending resumes needed queueing. Showing the latest parsed CVs for recruiter review. Provider status: ${queued.provider_status || "local fallback"}.`
        : `${queued.queued || 0} pending resume documents were queued. Provider status: ${queued.provider_status || "local fallback"}.`,
      metrics: [
        { label: "Queued", value: queued.queued || 0 },
        { label: "Provider", value: queued.provider_status || "local" }
      ],
      rows: resultRows(queued.items || queued.documents || [], (doc) => ({
        key: `parse-${doc.id}`,
        title: doc.candidate_name || doc.file_name || "Resume document",
        meta: doc.file_name || doc.document_type || "Queued resume document",
        status: doc.status || queued.provider_status || "Queued",
        route: doc.candidate_id ? `/app/candidates/${doc.candidate_id}` : "/app/ai-insights#resume-parsing-queue"
      })),
      route: "/app/ai-insights#resume-parsing-queue",
      route_label: "Open parsing queue"
    };
  }

  const riskReqs = requisitions
    .filter((req) => req.sla_health === "At Risk" || Number(req.days_open || 0) >= Number(req.sla_days || 0) * 0.65)
    .sort((a, b) => Number(b.days_open || 0) - Number(a.days_open || 0));
  if ((text.includes("requisition") || text.includes("role")) && (text.includes("risk") || text.includes("sla") || text.includes("healthy demand"))) {
    return {
      title: "At-risk requisitions",
      kind: "requisition-risk-list",
      badge: `${riskReqs.length} roles`,
      detail: " Filtered live requisitions by SLA pressure and aging. Review these before healthy demand.",
      summary: riskReqs.length
        ? `${riskReqs.length} requisitions show SLA pressure. Start with ${riskReqs[0].req_code} because it has the highest aging signal.`
        : "No requisitions currently meet the at-risk SLA threshold.",
      metrics: [
        { label: "At risk", value: riskReqs.length },
        { label: "Open demand", value: requisitions.filter((req) => req.status === "Open").length },
        { label: "Pending approval", value: requisitions.filter((req) => req.status === "Pending Approval" || Number(req.pending_approvals || 0) > 0).length }
      ],
      rows: resultRows(riskReqs, (req) => ({
        key: `risk-${req.id}`,
        requisition_id: req.id,
        title: `${req.req_code} - ${req.title}`,
        meta: `${req.department} - ${req.city}, ${req.country}`,
        status: `${req.days_open || 0}/${req.sla_days || 0} SLA days - ${req.sla_health || req.status}`,
        route: `/app/requisitions/${req.id}`
      })),
      route: "/app/requisitions?filter=At%20Risk#requisition-workbench",
      route_label: "Open at-risk requisitions"
    };
  }

  const pendingReqs = requisitions.filter((req) => req.status === "Pending Approval" || Number(req.pending_approvals || 0) > 0);
  const pendingOffers = offers.filter((offer) => offer.status === "Pending Approval" || safeItems(offer.approvals).some((approval) => approval.status === "Pending"));
  if (text.includes("approval") || text.includes("nudge") || text.includes("pending")) {
    return {
      title: "Approval nudge targets",
      badge: `${pendingReqs.length + pendingOffers.length} waiting`,
      detail: " Built an approval queue from requisitions and offers. No messages were sent automatically.",
      summary: pendingReqs.length || pendingOffers.length
        ? `${pendingReqs.length} requisitions and ${pendingOffers.length} offers are waiting for owner action. Draft nudges should go to the listed approval owners first.`
        : "No pending approval targets are currently visible in the loaded workspace.",
      metrics: [
        { label: "Req approvals", value: pendingReqs.length },
        { label: "Offer approvals", value: pendingOffers.length },
        { label: "Next owner", value: pendingReqs[0]?.hiring_manager || pendingOffers[0]?.approvals?.find((approval) => approval.status === "Pending")?.approver_role || "None" }
      ],
      rows: [
        ...resultRows(pendingReqs, (req) => ({
          key: `approval-req-${req.id}`,
          entity_type: "requisition",
          title: `${req.req_code} - ${req.title}`,
          meta: `Owner: ${req.hiring_manager || "Matrix owner"}`,
          status: `${req.pending_approvals || 0} pending steps`,
          route: `/app/requisitions/${req.id}`
        })),
        ...resultRows(pendingOffers, (offer) => ({
          key: `approval-offer-${offer.id}`,
          entity_type: "offer",
          title: `${offer.candidate_name} - ${offer.req_code}`,
          meta: "Offer approval",
          status: `${safeItems(offer.approvals).filter((approval) => approval.status === "Pending").length} pending steps`,
          route: `/app/offers/${offer.id}`
        }))
      ].slice(0, 6),
      route: "/app/requisitions?filter=Pending%20Approval#requisition-approval-queue",
      route_label: "Open approval queue"
    };
  }

  if (text.includes("cv optimizer") || text.includes("best cv") || text.includes("shortlist") || text.includes("ranking")) {
    const roleRows = requisitions
      .filter((req) => Number(req.submitted_candidates || req.applications?.length || 0) > 0)
      .sort((a, b) => Number(b.submitted_candidates || b.applications?.length || 0) - Number(a.submitted_candidates || a.applications?.length || 0));
    return {
      title: "CV optimizer roles",
      badge: `${roleRows.length} ready`,
      detail: " Found requisitions with applications ready for role-specific CV scoring. Open the optimizer to choose weights and analyze best CVs.",
      summary: roleRows.length
        ? `${roleRows[0].req_code} has the highest visible application volume and is the best first optimizer run.`
        : "No requisition with applications is currently loaded for optimizer scoring.",
      metrics: [
        { label: "Ready roles", value: roleRows.length },
        { label: "Active candidates", value: bootstrap?.metrics?.active_candidates || 0 },
        { label: "Minimum score", value: "Recruiter-selected" }
      ],
      rows: resultRows(roleRows, (req) => ({
        key: `optimizer-req-${req.id}`,
        entity_type: "requisition",
        title: `${req.req_code} - ${req.title}`,
        meta: `${req.department} - ${req.city}, ${req.country}`,
        status: `${req.submitted_candidates || req.applications?.length || 0} applications`,
        route: `/app/requisitions/${req.id}`
      })),
      route: "/app/ai-insights#cv-optimizer",
      route_label: "Open CV optimizer"
    };
  }

  if (text.includes("compensation") || text.includes("offer")) {
    const riskyOffers = offers
      .filter((offer) => offer.status !== "Accepted" || Number(offer.variance_percent || 0) > 5)
      .sort((a, b) => Number(b.variance_percent || 0) - Number(a.variance_percent || 0));
    return {
      title: "Offer and compensation review",
      badge: `${riskyOffers.length} offers`,
      detail: " Checked visible offers for approval friction, variance, expiry, and signature readiness.",
      summary: riskyOffers.length
        ? `${riskyOffers.length} offers need review before signature or follow-up. Highest variance is ${riskyOffers[0].candidate_name}.`
        : "No offer variance or approval risk is visible in the loaded offer ledger.",
      metrics: [
        { label: "Risk offers", value: riskyOffers.length },
        { label: "Total offers", value: offers.length },
        { label: "Accepted", value: offers.filter((offer) => offer.status === "Accepted").length }
      ],
      rows: resultRows(riskyOffers, (offer) => ({
        key: `offer-risk-${offer.id}`,
        entity_type: "offer",
        title: `${offer.candidate_name} - ${offer.req_code}`,
        meta: `${formatActionDate(offer.expiry_date)} expiry`,
        status: `${offer.status} - variance ${offer.variance_percent || 0}%`,
        route: `/app/offers/${offer.id}`
      })),
      route: route || "/app/offers#offer-ledger",
      route_label: "Open offer ledger"
    };
  }

  if (text.includes("consent") || text.includes("document")) {
    const consentRows = candidates.filter((candidate) => !candidate.consent_flag || !(candidate.skills || []).length);
    const risks = safeItems(aiInsights.compliance_risks);
    return {
      title: "Consent and document checks",
      badge: `${consentRows.length + risks.length} checks`,
      detail: " Reviewed candidate consent, profile completeness, and compliance risk classes before outreach or document processing.",
      summary: consentRows.length || risks.length
        ? `${consentRows.length} candidates need consent/profile review and ${risks.length} compliance risk classes are flagged.`
        : "Candidate consent and document-processing controls look clear in the loaded snapshot.",
      metrics: [
        { label: "Candidate checks", value: consentRows.length },
        { label: "Compliance risks", value: risks.length },
        { label: "Profiles", value: candidates.length }
      ],
      rows: consentRows.length
        ? resultRows(consentRows, (candidate) => ({
          key: `consent-candidate-${candidate.id}`,
          entity_type: "candidate",
          title: candidate.full_name,
          meta: candidate.location || candidate.source || "Candidate profile",
          status: candidate.consent_flag ? "Profile enrichment needed" : "Consent missing",
          route: `/app/candidates/${candidate.id}`
        }))
        : resultRows(risks, (risk) => ({ title: risk.title, meta: risk.action, status: risk.severity })),
      route: "/app/candidates#candidate-directory",
      route_label: "Open candidate directory"
    };
  }

  if (text.includes("preboarding") || text.includes("pre-boarding") || text.includes("joining")) {
    const openTasks = tasks.filter((task) => task.status !== "Completed" && task.status !== "Done");
    return {
      title: "Pre-boarding queue",
      badge: `${openTasks.length} open`,
      detail: " Built the live joining checklist from pre-boarding tasks and owner due dates.",
      summary: openTasks.length
        ? `${openTasks.length} tasks are open. Prioritize ${openTasks[0].candidate_name}'s ${openTasks[0].title}.`
        : "No open pre-boarding tasks are visible in the loaded workspace.",
      metrics: [
        { label: "Open tasks", value: openTasks.length },
        { label: "Completed", value: tasks.filter((task) => task.status === "Completed" || task.status === "Done").length },
        { label: "Owners", value: new Set(tasks.map((task) => task.owner_role).filter(Boolean)).size }
      ],
      rows: resultRows(openTasks, (task) => ({
        key: `preboarding-${task.id}`,
        entity_type: "preboarding_task",
        title: task.candidate_name,
        meta: task.title,
        status: `${task.owner_role || "Owner"} - due ${formatActionDate(task.due_date)}`,
        route: `/app/preboarding/${task.id}`
      })),
      route: "/app/preboarding#preboarding-queue",
      route_label: "Open preboarding queue"
    };
  }

  if (text.includes("pipeline") || text.includes("bottleneck") || text.includes("stage")) {
    const stagePressure = stageRows.length
      ? stageRows.slice().sort((a, b) => Number(b.count || 0) - Number(a.count || 0))
      : Object.values(pipelineCards.reduce((acc, card) => {
        acc[card.stage] ||= { stage: card.stage, count: 0, overdue: 0 };
        acc[card.stage].count += 1;
        return acc;
      }, {}));
    return {
      title: "Pipeline pressure result",
      badge: `${pipelineCards.length || stagePressure.reduce((sum, row) => sum + Number(row.count || 0), 0)} apps`,
      detail: " Calculated visible stage pressure and bottleneck candidates from the pipeline snapshot.",
      summary: stagePressure[0]
        ? `${stagePressure[0].stage} has the highest current volume with ${stagePressure[0].count} active records.`
        : "No pipeline stage pressure is visible in the current snapshot.",
      metrics: resultRows(stagePressure, (stage) => ({ label: stage.stage, value: stage.count || 0 })).slice(0, 3),
      rows: resultRows(pipelineCards, (card) => ({
        key: `pipeline-card-${card.id}`,
        entity_type: "application",
        title: card.candidate.full_name,
        meta: `${card.requisition.req_code} - ${card.requisition.title}`,
        status: `${card.stage} - ${card.score || 0}% match`,
        route: `/app/pipeline/applications/${card.id}`
      })),
      route: route || "/app/pipeline#pipeline-board",
      route_label: "Open pipeline board"
    };
  }

  if (text.includes("interview") || text.includes("feedback") || text.includes("schedule")) {
    const openInterviews = interviews.filter((interview) => ["Scheduled", "Feedback due"].includes(interview.outcome));
    return {
      title: "Interview action queue",
      badge: `${openInterviews.length} active`,
      detail: " Checked scheduled interviews and feedback gaps that need recruiter or panel action.",
      summary: openInterviews.length
        ? `${openInterviews.length} interviews need scheduling or feedback attention.`
        : "No active interview feedback or scheduling gaps are visible.",
      metrics: [
        { label: "Active", value: openInterviews.length },
        { label: "Completed", value: interviews.filter((interview) => ["Passed", "Rejected", "No Show"].includes(interview.outcome)).length }
      ],
      rows: resultRows(openInterviews, (interview) => ({
        key: `interview-${interview.id}`,
        entity_type: "interview",
        title: interview.candidate_name,
        meta: `${interview.req_code} - ${interview.type}`,
        status: `${interview.outcome} - ${formatActionDate(interview.scheduled_start)}`,
        route: `/app/interviews/${interview.id}`
      })),
      route: route || "/app/interviews#interview-queue",
      route_label: "Open interviews"
    };
  }

  if (text.includes("candidate") || text.includes("semantic")) {
    const topCandidates = candidates.slice(0, 6);
    return {
      title: text.includes("semantic") ? "Semantic search ready" : "Candidate detail result",
      badge: `${candidates.length} profiles`,
      detail: text.includes("semantic")
        ? " Open the semantic search workspace to run a skill, role, or intent query against candidate profiles."
        : " Prepared candidate profile context from the loaded talent directory.",
      summary: topCandidates.length
        ? `${topCandidates.length} candidate profiles are ready for review in the current snapshot.`
        : "No candidate profiles are currently loaded in this workspace.",
      metrics: [
        { label: "Profiles", value: candidates.length },
        { label: "With consent", value: candidates.filter((candidate) => candidate.consent_flag).length }
      ],
      rows: resultRows(topCandidates, (candidate) => ({
        key: `candidate-${candidate.id}`,
        entity_type: "candidate",
        title: candidate.full_name,
        meta: `${candidate.location || "Location not set"} - ${candidate.source || "Direct"}`,
        status: `${candidate.applications?.length || 0} applications`,
        route: `/app/candidates/${candidate.id}`
      })),
      route: text.includes("semantic") ? "/app/ai-insights#semantic-search" : (route || "/app/candidates#candidate-directory"),
      route_label: text.includes("semantic") ? "Open semantic search" : "Open candidate workspace"
    };
  }

  if (text.includes("posting") || text.includes("channel") || text.includes("copy") || text.includes("source performance") || text.includes("source analytics")) {
    const channelCounts = postings.reduce((acc, posting) => {
      acc[posting.channel] = (acc[posting.channel] || 0) + 1;
      return acc;
    }, {});
    return {
      title: text.includes("copy") ? "JD copy optimizer ready" : "Publishing channel result",
      badge: `${postings.length} postings`,
      detail: text.includes("copy")
        ? " Open JD optimizer to generate clearer, compliant job copy before publishing."
        : " Compared visible channel postings and source tags for publishing readiness.",
      summary: postings.length
        ? `${postings.length} postings are visible across ${Object.keys(channelCounts).length} channels.`
        : "No postings are currently loaded for channel analysis.",
      metrics: Object.entries(channelCounts).slice(0, 4).map(([label, value]) => ({ label, value })),
      rows: resultRows(postings, (posting) => ({
        key: `posting-${posting.id}`,
        entity_type: "job_posting",
        title: `${posting.req_code} - ${posting.requisition_title}`,
        meta: `${posting.channel} - ${posting.city}, ${posting.country}`,
        status: posting.status,
        route: `/app/job-postings/${posting.id}`
      })),
      route: text.includes("copy") ? "/app/ai-insights#jd-optimizer" : (route || "/app/job-postings#posting-queue"),
      route_label: text.includes("copy") ? "Open JD optimizer" : "Open postings"
    };
  }

  if (text.includes("provider") || text.includes("integration") || text.includes("readiness")) {
    const missing = providers.filter((provider) => !provider.configured || provider.status === "credential_required");
    return {
      title: "Provider readiness result",
      badge: `${missing.length} gaps`,
      detail: " Checked provider configuration readiness without exposing secrets.",
      summary: missing.length
        ? `${missing.length} providers need credentials, validation, or readiness review before go-live.`
        : "Visible providers look configured or locally available.",
      metrics: [
        { label: "Providers", value: providers.length },
        { label: "Configured", value: providers.filter((provider) => provider.configured).length },
        { label: "Gaps", value: missing.length }
      ],
      rows: resultRows(missing.length ? missing : providers, (provider) => ({
        key: `provider-${provider.id}`,
        entity_type: "provider",
        title: provider.provider_name || provider.provider_key,
        meta: provider.category || provider.mode || "Provider",
        status: provider.status || provider.health_status || "Configured",
        route: provider.id ? `/app/integrations/${provider.id}` : "/app/integrations#provider-readiness"
      })),
      route: route || "/app/integrations#provider-readiness",
      route_label: "Open integrations"
    };
  }

  if (text.includes("agency") || text.includes("supplier") || text.includes("vendor")) {
    const weakAgencies = agencies
      .filter((agency) => Number(agency.metrics?.shortlist_rate || 0) < 35)
      .sort((a, b) => Number(a.metrics?.shortlist_rate || 0) - Number(b.metrics?.shortlist_rate || 0));
    return {
      title: "Agency performance result",
      badge: `${weakAgencies.length} review`,
      detail: " Compared visible agency shortlist quality and SLA exposure.",
      summary: weakAgencies.length
        ? `${weakAgencies.length} agencies should be reviewed before assigning more demand.`
        : "Agency shortlist quality looks acceptable in the visible snapshot.",
      metrics: [
        { label: "Partners", value: agencies.length },
        { label: "Review", value: weakAgencies.length }
      ],
      rows: resultRows(weakAgencies.length ? weakAgencies : agencies, (agency) => ({
        key: `agency-${agency.id}`,
        entity_type: "agency",
        title: agency.name,
        meta: `${agency.contract_type} - ${agency.fee_model}`,
        status: `${agency.metrics?.shortlist_rate || 0}% shortlist`,
        route: `/app/agencies/${agency.id}`
      })),
      route: route || "/app/agencies#agency-records",
      route_label: "Open agencies"
    };
  }

  if (text.includes("talent") || text.includes("pool") || text.includes("rediscovery") || text.includes("campaign")) {
    const pools = safeItems(talentPools.pools);
    const segments = safeItems(talentPools.suggested_segments);
    return {
      title: "Talent pool recommendations",
      badge: `${pools.length} pools`,
      detail: " Prepared rediscovery pools, skill segments, and warm-candidate groupings from the current talent snapshot.",
      summary: pools.length
        ? `${pools[0].name} is the largest current pool and ${segments[0]?.skill || "top skills"} should be reviewed for the next rediscovery wave.`
        : "No saved talent pools are visible yet, but skill segments are ready for generation.",
      metrics: [
        { label: "Pools", value: pools.length },
        { label: "Campaigns", value: safeItems(talentPools.campaigns).length },
        { label: "Segments", value: segments.length }
      ],
      rows: pools.length
        ? resultRows(pools, (pool) => ({
          key: `pool-${pool.id}`,
          entity_type: "talent_pool",
          title: pool.name,
          meta: `${pool.member_count || 0} members`,
          status: `${safeItems(pool.campaigns).length} recent campaigns`,
          route: `/app/talent-pools/${pool.id}`
        }))
        : resultRows(segments, (segment) => ({
          key: `segment-${segment.skill}`,
          title: segment.skill,
          meta: "Suggested rediscovery segment",
          status: `${segment.count || 0} matching candidates`
        })),
      route: "/app/talent-pools",
      route_label: "Open talent pools"
    };
  }

  if (text.includes("governance") || text.includes("feature flag") || text.includes("scoring") || text.includes("policy")) {
    return {
      title: "Governance and configuration review",
      badge: `${adminFlags.length} flags`,
      detail: " Reviewed scoring controls, feature flags, and policy-linked configuration currently loaded in the admin workspace.",
      summary: adminFlags.length
        ? `${adminFlags.filter((flag) => !flag.enabled).length} flags are disabled and should be checked against rollout intent and provider readiness.`
        : "No feature flags were loaded for governance review.",
      metrics: [
        { label: "Flags", value: adminFlags.length },
        { label: "Disabled", value: adminFlags.filter((flag) => !flag.enabled).length },
        { label: "Workflow steps", value: safeItems(moduleData?.admin?.workflow_steps).length }
      ],
      rows: resultRows(adminFlags, (flag) => ({
        key: `flag-${flag.flag_name}`,
        title: flag.flag_name,
        meta: flag.enabled ? "Enabled" : "Disabled",
        status: Object.keys(flag.targeting || {}).length ? `${Object.keys(flag.targeting || {}).length} targeting rule(s)` : "Default targeting"
      })),
      route: "/app/admin",
      route_label: "Open governance settings"
    };
  }

  if (text.includes("audit") || text.includes("evidence") || text.includes("traceability")) {
    return {
      title: "Audit evidence review",
      badge: `${auditRows.length} rows`,
      detail: " Reviewed recent audit activity and evidence trails from the current SQL-backed recruitment workspace.",
      summary: auditRows.length
        ? `${auditRows[0].entity} activity is visible in the latest audit stream. Open audit for complete traceability and evidence export.`
        : "No audit events are visible in the current snapshot.",
      metrics: [
        { label: "Audit rows", value: auditRows.length },
        { label: "AI events", value: auditRows.filter((row) => String(row.entity || "").includes("AI") || String(row.action || "").includes("ai")).length },
        { label: "Compliance risks", value: safeItems(aiInsights.compliance_risks).length }
      ],
      rows: resultRows(auditRows, (row) => ({
        key: `audit-${row.id}`,
        title: `${row.entity} - ${row.action}`,
        meta: row.actor?.full_name || "System activity",
        status: formatActionDate(row.created_at)
      })),
      route: "/app/audit",
      route_label: "Open audit workspace"
    };
  }

  if (text.includes("analytics")) {
    const strongestSource = sourceRows.slice().sort((a, b) => Number(b.interview_rate || 0) - Number(a.interview_rate || 0))[0];
    return {
      title: "Recruitment analytics review",
      badge: `${sourceRows.length} sources`,
      detail: " Compared source quality, stage distribution, and SLA patterns from the current analytics snapshot.",
      summary: strongestSource
        ? `${strongestSource.source} is the strongest visible source at ${strongestSource.interview_rate || 0}% interview conversion.`
        : "Analytics results are limited until more applications and source records are present.",
      metrics: [
        { label: "Sources", value: sourceRows.length },
        { label: "SLA risks", value: safeItems(aiInsights.sla_predictions).filter((item) => item.risk === "High").length },
        { label: "Stages", value: stageRows.length }
      ],
      rows: resultRows(sourceRows, (source) => ({
        key: `source-${source.source}`,
        title: source.source,
        meta: `${source.candidates || 0} candidates`,
        status: `${source.interview_rate || 0}% interview rate`
      })),
      route: "/app/analytics#analytics-overview",
      route_label: "Open analytics overview"
    };
  }

  if (structured?.entity_type === "requisition" && entityId) {
    const req = requisitions.find((candidate) => candidate.id === entityId) || detail;
    return {
      title: req ? `${req.req_code} detail prepared` : "Requisition detail prepared",
      detail: " Prepared the selected requisition detail and live approval/SLA context.",
      summary: req ? `${req.title} is ${req.sla_health || req.status} with ${req.submitted_candidates || 0} submitted candidates.` : "Open the requisition detail panel for full context.",
      rows: req ? [{
        key: `structured-req-${req.id}`,
        entity_type: "requisition",
        title: req.title,
        meta: `${req.department} - ${req.city}, ${req.country}`,
        status: `${req.pending_approvals || 0} pending approvals`,
        route: `/app/requisitions/${req.id}`
      }] : [],
      route: route || `/app/requisitions/${entityId}`,
      route_label: "Open requisition detail"
    };
  }

  return {
    title: `${item} result`,
    detail: recommendationActionDetail(item),
    summary: "The action was resolved against the current recruitment workspace. Open the related workspace for deeper review.",
    metrics: [
      { label: "Module", value: moduleKey },
      { label: "Source", value: "Live snapshot" }
    ],
    rows: structured ? [{ title: structured.label, meta: structured.entity_type || "AI recommendation", status: structured.action_type || "review" }] : [],
    route,
    route_label: "Open related workspace"
  };
}

export default function AiEnhancementPanel({ moduleKey, bootstrap, moduleData, detail, onNavigate }) {
  const [copilotResult, setCopilotResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [activeAction, setActiveAction] = useState("");
  const [question, setQuestion] = useState("");
  const config = moduleAiConfig(moduleKey, { bootstrap, moduleData, detail });

  async function runAction(action) {
    setActiveAction(action.label);
    if (action.queueResumes) {
      setBusy(action.label);
      const preview = sidecarActionPreview(action, { moduleKey, config, bootstrap, moduleData, detail });
      setCopilotResult(preview);
      try {
        const queued = await api("/api/ai-insights/resume-parsing/queue", { method: "POST", body: JSON.stringify({}) });
        setCopilotResult({
          title: "Resume parsing queue updated",
          answer: queued.queue_mode === "review"
            ? "No pending resumes needed queueing. The latest parsed CVs are ready for recruiter review."
            : `${queued.queued || 0} pending resume documents were queued for parsing and candidate profile enrichment.`,
          highlights: [
            `Provider status: ${queued.provider_status || "local fallback"}`,
            queued.queue_mode === "review" ? `Reviewable CVs: ${queued.documents?.length || 0}` : `Queued documents: ${queued.queued || 0}`
          ],
          recommendation_objects: [
            { label: "Open parsing queue", route: "/app/ai-insights#resume-parsing-queue", entity_type: "ai_workbench" }
          ],
          recommended_actions: ["Open parsing queue"],
          rows: resultRows(queued.documents || [], (doc) => ({
            key: `parse-${doc.id}`,
            title: doc.candidate_name || doc.file_name || "Resume document",
            meta: doc.file_name || "Queued resume document",
            status: doc.status || queued.provider_status || "Queued",
            route: doc.candidate_id ? `/app/candidates/${doc.candidate_id}` : "/app/ai-insights#resume-parsing-queue"
          })),
          provider_mode: queued.provider_status || "local"
        });
      } catch (error) {
        setCopilotResult({
          ...preview,
          highlights: [...(preview.highlights || []), `Resume queue did not complete: ${error.message || "API unavailable"}`]
        });
      } finally {
        setBusy("");
      }
      return;
    }
    if (action.navigate) {
      onNavigate(action.navigate);
      focusRouteTarget(action.navigate);
      setCopilotResult({ title: `${action.label} opened`, answer: action.hint || "Opened the recommended AI workspace.", highlights: [], recommended_actions: [] });
      return;
    }
    setBusy(action.label);
    const preview = sidecarActionPreview(action, { moduleKey, config, bootstrap, moduleData, detail });
    setCopilotResult(preview);
    try {
      const result = await runModuleAi(moduleKey, action.key || slug(action.label), {
        question: action.question,
        requisition_id: detail?.id || null
      });
      setCopilotResult({
        ...preview,
        ...result,
        title: result.title || `${action.label} result`,
        answer: result.summary || preview.answer,
        highlights: result.evidence?.length ? result.evidence : preview.highlights,
        metrics: result.metrics || [],
        recommendation_objects: result.recommendations || [],
        recommended_actions: result.recommendations?.length
          ? result.recommendations.map((recommendation) => recommendation.label)
          : preview.recommended_actions,
        provider_mode: result.provider_mode,
        formula_version: result.formula_version
      });
    } catch (error) {
      setCopilotResult((current) => ({
        ...(current || sidecarActionPreview(action, { moduleKey, config, bootstrap, moduleData, detail })),
        highlights: [...((current?.highlights) || []), `Live AI call did not complete: ${error.message || "API unavailable"}`]
      }));
    } finally {
      setBusy("");
    }
  }

  async function askModule(event) {
    event.preventDefault();
    const prompt = question.trim();
    if (!prompt || busy) return;
    const matchedAction = bestActionForQuestion(config.actions, prompt);
    await runAction({
      key: matchedAction?.key || "custom-analysis",
      label: "Ask module",
      description: matchedAction?.description || "Analyzes a specific operational question using the current module snapshot.",
      question: prompt
    });
  }

  return (
    <aside className="ai-sidecar" aria-label={`${config.title} side panel`}>
      <div className="ai-sidecar-top">
        <div className="ai-sidecar-icon"><BrainCircuit size={19} /></div>
        <div>
          <span>{config.eyebrow}</span>
          <h2>{config.title}</h2>
          <p>{config.description}</p>
        </div>
      </div>
      <div className="ai-sidecar-metrics">
        {config.metrics.map((metric) => (
          <div key={metric.label}>
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
          </div>
        ))}
      </div>
      <div className="ai-sidecar-section">
        <h3>Recommended AI checks</h3>
        {config.suggestions.map((suggestion) => (
          <div className="ai-suggestion" key={suggestion}>
            <Sparkles size={14} />
            <span>{suggestion}</span>
          </div>
        ))}
      </div>
      <StructuredAiResult
        result={copilotResult}
        busy={Boolean(busy)}
        onNavigate={onNavigate}
        onChange={setCopilotResult}
        onResolveAction={(item, structured, route) => resolveAiRecommendationAction(item, structured, route, { moduleKey, bootstrap, moduleData, detail })}
        onResolveRowAction={(item, row, actionResult) => resolveAiResultRowDetail(item, row, actionResult, { detail })}
      />
      <form className="ai-sidecar-query" onSubmit={askModule}>
        <label htmlFor={`ai-query-${moduleKey}`}>Ask this module</label>
        <div>
          <input
            id={`ai-query-${moduleKey}`}
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={`Ask about ${config.title.replace(/^AI\s+/i, "").toLowerCase()}...`}
          />
          <button type="submit" disabled={!question.trim() || Boolean(busy)} aria-label="Run module question">
            {busy === "Ask module" ? <Loader2 className="spin" size={16} /> : <Search size={16} />}
          </button>
        </div>
        <small>Uses live tenant-scoped module data. Results are advisory and require human review.</small>
      </form>
      <div className="ai-sidecar-actions">
        {config.actions.map((action) => (
          <div className="ai-action-block" key={action.label}>
            <button className={cx(activeAction === action.label && "active")} type="button" onClick={() => runAction(action)} disabled={Boolean(busy)} aria-describedby={`ai-help-${slug(action.label)}`}>
              {busy === action.label ? <Loader2 className="spin" size={15} /> : <Sparkles size={15} />}
              <span>{action.label}</span>
              <InfoTooltip text={action.description || action.question || action.hint || "Runs this AI helper using the current module data."} />
            </button>
            <small id={`ai-help-${slug(action.label)}`}>
              {activeAction === action.label
                ? "Selected. Results and next actions appear above."
                : "Select to run against the current module data."}
            </small>
          </div>
        ))}
      </div>
    </aside>
  );
}

