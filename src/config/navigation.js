import {
  BarChart3,
  BrainCircuit,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  Database,
  FileSignature,
  FileUp,
  KanbanSquare,
  LayoutDashboard,
  Link2,
  ListChecks,
  Megaphone,
  Settings,
  ShieldCheck,
  Users
} from "lucide-react";
import { isRecruitmentServicesUiEnabled } from "../modules/recruitment-services/flags.js";

const recruitmentServicesNavItems = isRecruitmentServicesUiEnabled()
  ? [
      { key: "recruitment-services", label: "Service Overview", icon: Building2 },
      { key: "client-onboarding", label: "Client Onboarding", icon: FileUp },
      { key: "client-accounts", label: "Client Accounts", icon: Building2 },
      { key: "client-requirements", label: "Client Requirements", icon: BriefcaseBusiness },
      { key: "service-assignments", label: "Service Assignments", icon: Users },
      { key: "client-submissions", label: "Client Submissions", icon: FileUp },
      { key: "placement-finance", label: "Placement Finance", icon: FileSignature }
    ]
  : [];
const recruitmentServicesNavKeys = recruitmentServicesNavItems.map((item) => item.key);

export const navItems = [
  { key: "command", label: "Command Center", icon: LayoutDashboard },
  { key: "planner", label: "Planning Module", icon: CalendarClock },
  ...recruitmentServicesNavItems,
  { key: "requisitions", label: "Requisitions", icon: BriefcaseBusiness },
  { key: "job-postings", label: "Job Postings", icon: Megaphone },
  { key: "applicant-portal", label: "Applicant Portal", icon: FileUp },
  { key: "candidates", label: "Candidates", icon: Users },
  { key: "pipeline", label: "Pipeline", icon: KanbanSquare },
  { key: "interviews", label: "Interviews", icon: CalendarClock },
  { key: "preboarding", label: "Pre-boarding", icon: ListChecks },
  { key: "offers", label: "Offers", icon: FileSignature },
  { key: "agencies", label: "Agencies", icon: Building2 },
  { key: "talent-pools", label: "Talent Pools", icon: Database },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "ai-insights", label: "AI Insights", icon: BrainCircuit },
  { key: "integrations", label: "Integrations", icon: Link2 },
  { key: "admin", label: "Admin", icon: Settings },
  { key: "audit", label: "Audit", icon: ShieldCheck }
];

export const navSections = [
  { label: "Overview", keys: ["command", "planner", "analytics"] },
  ...(isRecruitmentServicesUiEnabled() ? [{ label: "Client Services", keys: recruitmentServicesNavKeys }] : []),
  { label: "Recruitment", keys: ["requisitions", "job-postings", "candidates", "pipeline", "interviews", "preboarding", "offers"] },
  { label: "Sourcing", keys: ["applicant-portal", "agencies", "talent-pools"] },
  { label: "Intelligence", keys: ["ai-insights"] },
  { label: "System", keys: ["integrations", "admin", "audit"] }
];

export const roleProfiles = {
  Admin: {
    defaultModule: "command",
    nav: ["command", "planner", ...recruitmentServicesNavKeys, "requisitions", "job-postings", "applicant-portal", "candidates", "pipeline", "interviews", "preboarding", "offers", "agencies", "talent-pools", "analytics", "ai-insights", "integrations", "admin", "audit"],
    summary: "Full enterprise administration, governance, audit, integrations, and hiring operations.",
    cards: [
      { label: "Tenant governance", value: "Admin", helper: "Roles, setup, master data" },
      { label: "Audit coverage", value: "Full", helper: "All activity and provider logs" },
      { label: "Install readiness", value: "Enterprise", helper: "Security and integration checks" }
    ],
    tasks: [
      { title: "Review admin configuration", copy: "Validate roles, departments, locations, feature flags, and scoring weights before production use.", target: "admin" },
      { title: "Inspect integration readiness", copy: "Confirm provider adapters and local fallbacks are configured before go-live.", target: "integrations" },
      { title: "Monitor audit evidence", copy: "Review workflow events and AI governance logs.", target: "audit" }
    ]
  },
  "TA Lead": {
    defaultModule: "command",
    nav: ["command", "planner", ...recruitmentServicesNavKeys, "requisitions", "job-postings", "candidates", "pipeline", "interviews", "preboarding", "offers", "agencies", "talent-pools", "analytics", "ai-insights", "audit"],
    summary: "Own hiring demand, SLA pressure, recruiter capacity, source quality, and offer movement.",
    cards: [
      { label: "Open demand", value: "Live", helper: "Requisition load and SLA" },
      { label: "Source quality", value: "Tracked", helper: "Portal, agency, LinkedIn, referral" },
      { label: "AI oversight", value: "Explainable", helper: "Shortlist and risk review" }
    ],
    tasks: [
      { title: "Clear SLA risks", copy: "Review requisitions and pipeline stages that are aging fastest.", target: "requisitions" },
      { title: "Balance recruiter load", copy: "Use the pipeline and analytics views to redirect sourcing effort.", target: "pipeline" },
      { title: "Run AI optimizer", copy: "Use local AI ranking and explanations for high-volume roles.", target: "ai-insights" }
    ]
  },
  Recruiter: {
    defaultModule: "pipeline",
    nav: ["command", "planner", ...recruitmentServicesNavKeys, "requisitions", "job-postings", "candidates", "pipeline", "interviews", "preboarding", "offers", "talent-pools", "ai-insights"],
    summary: "Work active candidates, publish postings, move pipeline stages, schedule interviews, and prepare offers.",
    cards: [
      { label: "Active candidates", value: "Pipeline", helper: "Daily movement and shortlist" },
      { label: "Posting actions", value: "Live", helper: "Publish, sync, withdraw" },
      { label: "Candidate comms", value: "Ready", helper: "Email drafts and follow-ups" }
    ],
    tasks: [
      { title: "Advance active candidates", copy: "Open the pipeline and move candidates through backend-owned stages.", target: "pipeline" },
      { title: "Review candidate profiles", copy: "Inspect skills, consent, applications, and duplicate status.", target: "candidates" },
      { title: "Prepare interview and offer actions", copy: "Schedule panels and trigger signature flows when configured.", target: "interviews" }
    ]
  },
  "Hiring Manager": {
    defaultModule: "requisitions",
    nav: ["command", "planner", "requisitions", "candidates", "pipeline", "interviews", "analytics"],
    summary: "Review role demand, approve requisitions, evaluate shortlists, and provide interview feedback.",
    cards: [
      { label: "Req ownership", value: "Assigned", helper: "Demand and approvals" },
      { label: "Shortlist review", value: "Focused", helper: "Candidates by role" },
      { label: "Feedback", value: "Required", helper: "Interview scorecards" }
    ],
    tasks: [
      { title: "Review approval queue", copy: "Open requisitions that need hiring-manager decisions.", target: "requisitions" },
      { title: "Inspect role pipeline", copy: "Review candidates grouped by requisition and stage.", target: "pipeline" },
      { title: "Complete interview feedback", copy: "Use interview management to close feedback gaps.", target: "interviews" }
    ]
  },
  Interviewer: {
    defaultModule: "interviews",
    nav: ["command", "planner", "interviews", "candidates", "pipeline"],
    summary: "Focus on assigned interviews, candidate context, scorecards, and feedback completion.",
    cards: [
      { label: "Interview queue", value: "Focused", helper: "Scheduled panels" },
      { label: "Scorecards", value: "Structured", helper: "Criteria-based review" },
      { label: "PII scope", value: "Limited", helper: "Need-to-know access" }
    ],
    tasks: [
      { title: "Open interview schedule", copy: "Review panel timing, candidate context, and feedback status.", target: "interviews" },
      { title: "Check candidate context", copy: "View role-related candidate information without unnecessary PII.", target: "candidates" }
    ]
  },
  Finance: {
    defaultModule: "offers",
    nav: ["command", "planner", ...recruitmentServicesNavKeys, "requisitions", "offers", "analytics", "audit"],
    summary: "Review budget variance, offer approvals, compensation guardrails, and finance audit evidence.",
    cards: [
      { label: "Offer approvals", value: "Priority", helper: "Compensation guardrails" },
      { label: "Budget control", value: "Tracked", helper: "Req and offer variance" },
      { label: "Audit trail", value: "Visible", helper: "Approval evidence" }
    ],
    tasks: [
      { title: "Review offer approvals", copy: "Open offers with compensation variance or pending finance approvals.", target: "offers" },
      { title: "Inspect requisition budgets", copy: "Check role budgets and approval route evidence.", target: "requisitions" }
    ]
  },
  Agency: {
    defaultModule: "agencies",
    nav: ["command", "planner", "requisitions", "agencies", "candidates"],
    summary: "Track supplier submissions, SLA follow-ups, shortlist quality, and duplicate submission controls.",
    cards: [
      { label: "Supplier SLA", value: "Tracked", helper: "Submissions and follow-up" },
      { label: "Open roles", value: "Visible", helper: "Agency-suitable demand" },
      { label: "Shortlist quality", value: "Measured", helper: "Submission outcomes" }
    ],
    tasks: [
      { title: "Review agency performance", copy: "Open partner metrics and SLA follow-up actions.", target: "agencies" },
      { title: "Check open demand", copy: "Review requisitions suitable for partner sourcing.", target: "requisitions" }
    ]
  },
  Candidate: {
    defaultModule: "applicant-portal",
    nav: ["applicant-portal"],
    summary: "Applicant-facing job discovery and application submission.",
    cards: [
      { label: "Open roles", value: "Career portal", helper: "Apply from published jobs" },
      { label: "Application status", value: "Tracked", helper: "SQL pipeline record" },
      { label: "Consent", value: "Required", helper: "Resume and communication processing" }
    ],
    tasks: [
      { title: "Open applicant portal", copy: "Browse published roles and submit a real application with resume upload.", target: "applicant-portal" }
    ]
  }
};
