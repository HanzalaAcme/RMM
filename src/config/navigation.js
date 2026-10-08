import {
  Activity,
  BarChart3,
  BellRing,
  BadgeDollarSign,
  BrainCircuit,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  ClipboardCheck,
  Database,
  ClipboardList,
  ClipboardPenLine,
  ContactRound,
  FileSignature,
  FileUp,
  UserRoundPlus,
  PhoneCall,
  KanbanSquare,
  LayoutDashboard,
  Link2,
  ListChecks,
  Megaphone,
  PanelsTopLeft,
  Send,
  Settings,
  ShieldCheck,
  Users,
  UserRoundCog
} from "lucide-react";
import { isRecruitmentServicesUiEnabled } from "../modules/recruitment-services/flags.js";

const recruitmentServicesNavItems = isRecruitmentServicesUiEnabled()
  ? [
      { key: "recruitment-services", label: "Service Overview", icon: PanelsTopLeft },
      { key: "client-onboarding", label: "Client Onboarding", icon: FileUp, hidden: true },
      { key: "client-accounts", label: "Client Accounts", icon: ContactRound },
      { key: "client-requirements", label: "Client Requirements", icon: ClipboardPenLine },
      { key: "service-assignments", label: "Service Assignments", icon: UserRoundCog },
      { key: "client-submissions", label: "Client Submissions", icon: Send },
      { key: "placement-finance", label: "Placement Finance", icon: BadgeDollarSign }
    ]
  : [];
const recruitmentServicesNavKeys = recruitmentServicesNavItems.map((item) => item.key);

export const navItems = [
  { key: "command", label: "Command Center", icon: LayoutDashboard },
  { key: "sales-command", label: "Sales Command Center", icon: LayoutDashboard },
  { key: "dm-approvals", label: "Approvals", icon: ClipboardCheck },
  { key: "planner", label: "Planning Module", icon: CalendarClock },
  ...recruitmentServicesNavItems,
  { key: "client-notifications", label: "Client Notification", icon: BellRing },
  { key: "requisitions", label: "Requisitions", icon: BriefcaseBusiness },
  { key: "job-postings", label: "Job Postings", icon: Megaphone },
  { key: "applicant-portal", label: "Applicant Portal", icon: FileUp },
  { key: "candidates", label: "Candidates", icon: Users },
  { key: "add-profiles", label: "Add Profiles", icon: UserRoundPlus },
  { key: "pipeline", label: "Pipeline", icon: KanbanSquare },
  { key: "interviews", label: "Interviews", icon: CalendarClock },
  { key: "preboarding", label: "Pre-boarding", icon: ListChecks },
  { key: "offers", label: "Offers", icon: FileSignature },
  { key: "agencies", label: "Agencies", icon: Building2 },
  { key: "talent-pools", label: "Talent Pools", icon: Database },
  { key: "analytics", label: "Analytics", icon: BarChart3 },
  { key: "ai-insights", label: "AI Insights", icon: BrainCircuit },
  { key: "ai-screening-tests", label: "AI Screening Tests", icon: ClipboardList },
  { key: "ai-interview-calls", label: "AI Interview Calls", icon: PhoneCall },
  { key: "integrations", label: "Integrations", icon: Link2 },
  { key: "operations", label: "Operations & Readiness", icon: Activity },
  { key: "admin", label: "System Settings", icon: Settings },
  { key: "audit", label: "Audit", icon: ShieldCheck }
];

export const navSections = [
  { label: "Overview", keys: ["command", "sales-command", "dm-approvals", "planner", "analytics"] },
  ...(isRecruitmentServicesUiEnabled() ? [{ label: "Client Services", keys: [...recruitmentServicesNavKeys, "client-notifications"] }] : []),
  { label: "Recruitment", keys: ["requisitions", "job-postings", "add-profiles", "candidates", "pipeline", "interviews", "preboarding", "offers"] },
  { label: "Sourcing", keys: ["applicant-portal", "agencies", "talent-pools"] },
  { label: "Intelligence", keys: ["ai-insights", "ai-screening-tests", "ai-interview-calls"] },
  { label: "System", keys: ["operations", "integrations", "admin", "audit"] }
];

const blankDemoRoleProfile = (title, summary = "No modules have been assigned to this role yet.") => ({
  defaultModule: "command",
  nav: [],
  title,
  eyebrow: "Role",
  summary,
  description: summary,
  cards: [],
  tasks: []
});

const dmNav = [
  "command",
  "dm-approvals",
  "planner",
  "recruitment-services",
  "client-accounts",
  "client-requirements",
  "service-assignments",
  "client-submissions",
  "placement-finance",
  "client-notifications",
  "requisitions",
  "add-profiles",
  "candidates",
  "pipeline",
  "interviews",
  "preboarding",
  "offers",
  "analytics",
  "ai-insights",
  "ai-screening-tests",
  "ai-interview-calls",
  "audit"
];

const salesNav = [
  "sales-command",
  "planner",
  "client-accounts",
  "client-requirements",
  "service-assignments",
  "client-submissions",
  "add-profiles",
  "candidates",
  "pipeline",
  "interviews",
  "offers",
  "preboarding",
  "placement-finance",
  "analytics",
  "ai-insights",
  "ai-screening-tests",
  "ai-interview-calls"
];

const recruiterNav = [
  "command",
  "planner",
  "service-assignments",
  "client-requirements",
  "requisitions",
  "add-profiles",
  "candidates",
  "pipeline",
  "client-submissions",
  "interviews",
  "offers",
  "preboarding",
  "analytics",
  "ai-insights",
  "ai-screening-tests",
  "ai-interview-calls"
];

export const roleProfiles = {
  Admin: {
    defaultModule: "command",
    nav: ["command", "planner", ...recruitmentServicesNavKeys, "requisitions", "job-postings", "applicant-portal", "add-profiles", "candidates", "pipeline", "interviews", "preboarding", "offers", "agencies", "talent-pools", "analytics", "ai-insights", "ai-screening-tests", "ai-interview-calls", "operations", "integrations", "admin", "audit"],
    title: "Super Admin Workspace",
    eyebrow: "Super Admin",
    summary: "Full system access across client services, recruitment delivery, approvals, governance, integrations, and performance.",
    cards: [
      { label: "Access", value: "Full", helper: "All modules enabled" },
      { label: "Audit coverage", value: "Full", helper: "All activity and provider logs" },
      { label: "Controls", value: "System", helper: "Settings and master data" }
    ],
    tasks: [
      { title: "Review command center", copy: "Inspect client intake, requisition approvals, recruitment health, and SLA pressure.", target: "command" },
      { title: "Inspect client services", copy: "Monitor commercial readiness, service assignments, submissions, and finance handoff.", target: "recruitment-services" },
      { title: "Monitor governance", copy: "Review audit evidence, integrations, and master data readiness.", target: "audit" }
    ]
  },
  "Divisional Manager": {
    defaultModule: "command",
    nav: dmNav,
    title: "Divisional Manager Workspace",
    eyebrow: "Operational owner",
    summary: "Owns the RaaS360 lifecycle from client approval and requisition allocation through delivery quality, joining, invoice trigger approval, and executive analytics.",
    description: "Client onboarding, requisition approval, recruiter allocation, shortlist quality review, delivery monitoring, invoice trigger approval, and operational reporting.",
    cards: [
      { label: "Client lifecycle", value: "Owner", helper: "Approvals, activation, clarification" },
      { label: "Recruiter allocation", value: "Controls", helper: "Assign and reassign delivery owners" },
      { label: "Invoice trigger", value: "Approves", helper: "Placement and commercial evidence" }
    ],
    tasks: [
      { title: "Review client registrations", copy: "Approve, reject, or request clarification before activating client accounts.", target: "dm-approvals" },
      { title: "Approve new requisitions", copy: "Validate client requirements, priority, SLA, duplicate demand, and recruitment readiness.", target: "client-requirements" },
      { title: "Review shortlists", copy: "Check match, salary, notice period, experience, and client expectations before submission.", target: "client-submissions" },
      { title: "Approve invoice trigger", copy: "Confirm joined placements, fees, terms, taxes, discounts, and billing readiness.", target: "placement-finance" },
      { title: "Monitor executive KPIs", copy: "Track clients, requisitions, recruiter performance, pipeline health, revenue, and SLA risk.", target: "analytics" }
    ]
  },
  "Sales - Business Development Manager": {
    defaultModule: "sales-command",
    nav: salesNav,
    title: "Sales - Business Development Manager Workspace",
    eyebrow: "Account owner",
    summary: "Owns assigned clients from lead qualification through requirements, recruiter assignment, client submissions, interviews, offers, joining follow-up, and Finance notification.",
    description: "Sales can work only on assigned client accounts and Sales-owned requisitions. DM approval remains the upstream governance gate before activation and recruitment delivery can move forward.",
    cards: [
      { label: "Client scope", value: "Own only", helper: "Assigned accounts and requisitions" },
      { label: "Delivery approval", value: "Sales lane", helper: "Shortlist forwarding and client coordination" },
      { label: "Finance handoff", value: "Notify", helper: "No invoice approval access" }
    ],
    tasks: [
      { title: "Manage assigned clients", copy: "Register clients, update account details, request clarification, and monitor DM activation status.", target: "client-accounts" },
      { title: "Create client requisitions", copy: "Capture requirements, clarify scope, and prepare demand for DM governance review.", target: "client-requirements" },
      { title: "Assign recruiters", copy: "Allocate recruiters only after DM-approved requirements enter the assignment lane.", target: "service-assignments" },
      { title: "Forward client shortlists", copy: "Review submitted profiles for quality, fit, salary, notice, and client preference before sending to client.", target: "client-submissions" },
      { title: "Coordinate interviews and offers", copy: "Track client feedback, interview movement, offer status, joining risk, and replacement readiness.", target: "interviews" },
      { title: "Notify Finance", copy: "After verified joining, send the placement and commercial evidence to Finance for invoicing.", target: "placement-finance" }
    ]
  },
  Recruiter: {
    defaultModule: "command",
    nav: recruiterNav,
    title: "Recruiter Command Center",
    eyebrow: "Candidate delivery owner",
    summary: "Owns assigned requisitions from acceptance through sourcing, screening, shortlist preparation, interviews, offers, joining confirmation, and post-joining follow-up.",
    description: "Recruiter access is limited to assigned requisitions and candidate delivery work. Sales owns the client relationship, while DM keeps operational governance.",
    cards: [
      { label: "Assignments", value: "Own", helper: "Assigned recruiter work only" },
      { label: "Pipeline", value: "Delivery", helper: "Sourced, screened, shortlisted, interviewed" },
      { label: "Joining", value: "Follow-up", helper: "Offer, pre-boarding, dropout risk" }
    ],
    tasks: [
      { title: "Accept assigned requisitions", copy: "Open active service assignments, accept ownership, and mark recruitment started.", target: "service-assignments" },
      { title: "Review requirements", copy: "Read JD, skills, budget, notice period, client preferences, and raise queries to Sales when unclear.", target: "client-requirements" },
      { title: "Source and screen candidates", copy: "Add CVs, parse resumes, validate skills, salary, notice period, location, availability, and communication fit.", target: "candidates" },
      { title: "Move candidate pipeline", copy: "Track suitable, rejected, hold, future-pipeline, interview, selected, offered, and joined movement.", target: "pipeline" },
      { title: "Prepare Sales handoff", copy: "Move reviewed CV packets into Sales Handoff, then submit them to Sales with assessment, skill matrix, salary, notice, availability, and screening notes.", target: "client-submissions" },
      { title: "Plan delivery work", copy: "Use the planning module for interviews, reminders, follow-ups, task deadlines, and recruiter-owned schedule movement.", target: "planner" },
      { title: "Coordinate interviews and joining", copy: "Schedule interviews, collect feedback, update offer acceptance, pre-boarding, joining, and replacement risk.", target: "interviews" }
    ]
  }
};
