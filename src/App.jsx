import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import EmptyModule from "./components/Common/EmptyModule.jsx";
import ModuleErrorBoundary from "./components/Common/ModuleErrorBoundary.jsx";
import ModuleHeader from "./components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "./components/Common/OperationalRecordPanel.jsx";
import StatusPill from "./components/Common/StatusPill.jsx";
import RequirementPacket from "./components/Common/RequirementPacket.jsx";
import { isPortalPath, portalPaths } from "./modules/ClientPortal/routes.js";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  BrainCircuit,
  BriefcaseBusiness,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardList,
  ClipboardCheck,
  Database,
  Eye,
  EyeOff,
  FileSignature,
  FileUp,
  Filter,
  Globe2,
  Info,
  LayoutDashboard,
  Link2,
  ListChecks,
  Loader2,
  Menu,
  Megaphone,
  Plus,
  PhoneCall,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  UserCheck,
  WalletCards,
  X
} from "lucide-react";
import { api, apiForm } from "./services/api.js";
import {
  getNotifications,
  getRecordDetail,
  globalSearch,
  markAllNotificationsRead,
  markNotificationRead
} from "./services/staffApi.js";
import { navItems, navSections, roleProfiles } from "./config/navigation.js";
import { adminActions, routeForActionTarget } from "./config/actions.js";
import AiEnhancementPanel from "./components/AI/AiEnhancementPanel.jsx";
import RouteRecordPanel from "./components/Common/RouteRecordPanel.jsx";
import PipelineTransitionDialog from "./components/Pipeline/PipelineTransitionDialog.jsx";
import CreateRequisitionDialog from "./components/Requisitions/CreateRequisitionDialog.jsx";
import { displayRoleLabel } from "./utils/roleLabels.js";

const rememberedStaffKey = "rmm_remembered_staff";
const staffHandoffKey = "rmm_staff_handoff";

function readRememberedStaff() {
  try {
    const handoff = JSON.parse(window.sessionStorage.getItem(staffHandoffKey) || "null");
    const remembered = handoff || JSON.parse(window.localStorage.getItem(rememberedStaffKey) || "null");
    const email = String(remembered?.email || "").trim();
    const normalizedEmail = email.toLowerCase();
    if (!email || normalizedEmail.endsWith(".example") || normalizedEmail.includes("@acme.example")) return null;
    return {
      email,
      role: remembered?.role || "Staff",
      job_title: String(remembered?.job_title || "").trim()
    };
  } catch {
    return null;
  }
}

function staffRoleDisplayName(role, jobTitle = "") {
  return jobTitle || (role === "Admin" ? "Super Admin" : role || "Staff");
}

const AdminModule = lazy(() => import("./modules/Admin/index.jsx"));
const AgenciesModule = lazy(() => import("./modules/Agencies/index.jsx"));
const AiInsightsModule = lazy(() => import("./modules/AiInsights/index.jsx"));
const AnalyticsPanel = lazy(() => import("./modules/Analytics/index.jsx"));
const AuditPanel = lazy(() => import("./modules/Audit/index.jsx"));
const CandidatesModuleInteractive = lazy(() => import("./modules/Candidates/index.jsx"));
const AddProfilesModule = lazy(() => import("./modules/AddProfiles/index.jsx"));
const IntegrationsModule = lazy(() => import("./modules/Integrations/index.jsx"));
const InterviewsModule = lazy(() => import("./modules/Interviews/index.jsx"));
const JobPostingsModule = lazy(() => import("./modules/JobPostings/index.jsx"));
const AiCallsModule = lazy(() => import("./modules/AiCalls/index.jsx"));
const CandidateAiInterview = lazy(() => import("./modules/CandidateAiInterview/index.jsx"));
const CandidateAiScreening = lazy(() => import("./modules/CandidateAiScreening/index.jsx"));
const ClientPortal = lazy(() => import("./modules/ClientPortal/index.jsx"));
const ClientNotificationsModule = lazy(() => import("./modules/ClientNotifications/index.jsx"));
const AiScreeningModule = lazy(() => import("./modules/AiScreening/index.jsx"));
const OffersModule = lazy(() => import("./modules/Offers/index.jsx"));
const OperationsModule = lazy(() => import("./modules/Operations/index.jsx"));
const PipelineModule = lazy(() => import("./modules/Pipeline/index.jsx"));
const PlannerModule = lazy(() => import("./modules/Planner/index.jsx"));
const PreboardingModule = lazy(() => import("./modules/Preboarding/index.jsx"));
const RequisitionsModule = lazy(() => import("./modules/Requisitions/index.jsx"));
const TalentPoolsModule = lazy(() => import("./modules/TalentPools/index.jsx"));
const RecruitmentServicesModule = lazy(() => import("./modules/recruitment-services/index.jsx"));
const ServiceAssignmentWorkspace = lazy(() => import("./modules/recruitment-services/ServiceAssignmentWorkspace.jsx"));

const appMode = import.meta.env.VITE_APP_MODE || import.meta.env.MODE || "development";
const recruitmentServicesRouteKeys = new Set([
  "recruitment-services",
  "client-onboarding",
  "client-accounts",
  "client-requirements",
  "service-assignments",
  "client-submissions",
  "placement-finance"
]);

function roleProfile(role) {
  return roleProfiles[role] || roleProfiles.Admin;
}

function visibleNavItems(role) {
  const allowed = new Set(roleProfile(role).nav);
  return navItems
    .filter((item) => allowed.has(item.key) && !item.hidden)
    .map((item) => (
      role === "Recruiter" && item.key === "client-submissions"
        ? { ...item, label: "Sales Handoff" }
        : item
    ));
}

const stageOrder = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];

const moduleEndpointMap = {
  "job-postings": "/api/job-postings",
  candidates: "/api/candidates",
  "add-profiles": "/api/candidates",
  pipeline: "/api/pipeline",
  interviews: "/api/interviews",
  offers: "/api/offers",
  preboarding: "/api/preboarding",
  planner: "/api/planner",
  agencies: "/api/agencies",
  "talent-pools": "/api/talent-pools",
  integrations: "/api/integrations",
  operations: "/api/admin/operations",
  admin: "/api/admin/master-data",
  "ai-insights": "/api/ai-insights",
  "ai-screening-tests": "/api/ai-insights",
  "ai-interview-calls": "/api/ai-insights"
};
const bootstrapCacheBaseKey = "rmm:api:/api/bootstrap:v2";

function canScrollVertically(element, deltaY) {
  if (!element || element === document.body || element === document.documentElement) return false;
  const style = window.getComputedStyle(element);
  if (!["auto", "scroll", "overlay"].includes(style.overflowY)) return false;
  const distance = element.scrollHeight - element.clientHeight;
  if (distance <= 1) return false;
  if (deltaY > 0) return element.scrollTop < distance - 1;
  if (deltaY < 0) return element.scrollTop > 1;
  return false;
}

function shouldLetNestedScroll(target, deltaY, mainScroller) {
  if (!(target instanceof Element)) return false;
  let nested = target;
  while (nested && nested !== mainScroller) {
    if (canScrollVertically(nested, deltaY)) return true;
    nested = nested.parentElement;
  }
  return false;
}

function scrollMainContent(scroller, amount, behavior = "auto") {
  if (!scroller || !amount) return false;
  const before = scroller.scrollTop;
  if (behavior === "auto") {
    scroller.scrollTop = Math.max(
      0,
      Math.min(scroller.scrollHeight - scroller.clientHeight, before + amount)
    );
  } else {
    scroller.scrollBy({ top: amount, behavior });
  }
  return Math.abs(scroller.scrollTop - before) > 0;
}

function modulePath(key) {
  return `/app/${key === "command" ? "command" : key}`;
}

function parseAppRoute(pathname = window.location.pathname) {
  const cleanPathname = String(pathname).split("?")[0].split("#")[0];
  const parts = cleanPathname.split("/").filter(Boolean);
  if (parts[0] !== "app") return { module: "command", detailType: null, detailId: null };
  const module = parts[1] || "command";
  if (module === "candidates" && parts[2] === "new" && parts.length === 3) {
    return { module, view: "new", detailType: null, detailId: null };
  }
  if (module === "pipeline" && parts[2] === "applications" && parts[3]) {
    return { module: "pipeline", detailType: "application", detailId: Number(parts[3]) };
  }
  if (module === "offers" && parts[2] && parts[3] === "signature") {
    return { module: "offers", detailType: "offer_signature", detailId: Number(parts[2]) };
  }
  if (module === "placement-finance" && parts[2] === "placements" && parts[3]) {
    return { module, detailType: "service_placement", detailId: Number(parts[3]) };
  }
  if (module === "placement-finance" && parts[2] === "invoices" && parts[3]) {
    return { module, detailType: "service_invoice", detailId: Number(parts[3]) };
  }
  if (module === "client-accounts" && parts[2] === "contracts" && parts[3]) {
    return { module, detailType: "service_contract", detailId: Number(parts[3]) };
  }
  const detailTypeMap = {
    requisitions: "requisition",
    candidates: "candidate",
    interviews: "interview",
    offers: "offer",
    preboarding: "preboarding_task",
    agencies: "agency",
    "job-postings": "job_posting",
    "talent-pools": "talent_pool",
    integrations: "provider",
    audit: "audit",
    "client-accounts": "service_client",
    "client-requirements": "service_requirement",
    "service-assignments": "service_assignment",
    "client-submissions": "service_submission",
    "placement-finance": "service_invoice",
    "recruitment-services": "service_client"
  };
  return {
    module,
    detailType: parts[2] ? detailTypeMap[module] || null : null,
    detailId: parts[2] ? Number(parts[2]) : null
  };
}

function formatMoney(value, currency = "AED") {
  return new Intl.NumberFormat("en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(value || 0);
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function readSessionCache(key, maxAgeMs = 5 * 60 * 1000) {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.storedAt || Date.now() - parsed.storedAt > maxAgeMs) return null;
    return parsed.value;
  } catch {
    return null;
  }
}

function writeSessionCache(key, value) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ storedAt: Date.now(), value }));
  } catch {
    // Storage can be unavailable in private browsing; the app should still work.
  }
}

function cacheIdentityKey(auth) {
  const actor = auth?.actor || {};
  return actor.email || actor.id || auth?.user_id || auth?.role || "anonymous";
}

function scopedApiCacheKey(endpoint, auth) {
  return `rmm:api:${cacheIdentityKey(auth)}:${endpoint}`;
}

function clearApiSessionCache() {
  try {
    Object.keys(window.sessionStorage)
      .filter((key) => key.startsWith("rmm:api:"))
      .forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // Storage can be unavailable in private browsing; the app should still work.
  }
}

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function AcmeLogo({ subtitle = "GLOBAL HUB", surface = "dark", fullBrand = false, imageSrc = "/acme-global-logo.png" }) {
  return (
    <div className={cx("acme-logo", surface === "light" && "light", fullBrand && "full-brand")}>
      <img className="acme-logo-image" src={imageSrc} alt="ACME Global Hub" />
      {!fullBrand && (
        <div className="acme-logo-copy">
          <strong>ACME Global Hub</strong>
          <span>{subtitle}</span>
        </div>
      )}
    </div>
  );
}

function LoginScreen({ onLogin, setupStatus, onSetupComplete }) {
  const [mode, setMode] = useState(() => window.location.hash.startsWith("#careers") ? "apply" : "staff");
  const [rememberedStaff, setRememberedStaff] = useState(readRememberedStaff);
  const [staffEmail, setStaffEmail] = useState(() => readRememberedStaff()?.email || "");
  const [staffPassword, setStaffPassword] = useState("");
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const staffEmailInputRef = useRef(null);
  const staffPasswordInputRef = useRef(null);
  const [candidateEmail, setCandidateEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [setup, setSetup] = useState({
    setup_token: "",
    tenant_code: "acme-global",
    tenant_name: "ACME Global Hub",
    region: "GCC/MEA",
    company_name: "ACME Global Hub Holding",
    country: "United Arab Emirates",
    currency: "AED",
    admin_name: "System Administrator",
    admin_email: "",
    admin_password: ""
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const clearSavedDemoCredential = window.setTimeout(() => {
      const restoredEmail = String(staffEmailInputRef.current?.value || "").trim().toLowerCase();
      if (!restoredEmail.endsWith(".example") && !restoredEmail.includes("@acme.example")) return;
      window.localStorage.removeItem(rememberedStaffKey);
      window.sessionStorage.removeItem(staffHandoffKey);
      setRememberedStaff(null);
      setStaffEmail("");
      setStaffPassword("");
      if (staffEmailInputRef.current) staffEmailInputRef.current.value = "";
      if (staffPasswordInputRef.current) staffPasswordInputRef.current.value = "";
    }, 150);
    return () => window.clearTimeout(clearSavedDemoCredential);
  }, []);
  async function staffLogin(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const auth = await api("/api/auth/staff/password-login", {
        method: "POST",
        body: JSON.stringify({ email: staffEmail.trim(), password: staffPassword })
      });
      const nextRememberedStaff = {
        email: String(auth.actor?.email || staffEmail).trim(),
        role: auth.role || auth.actor?.role || rememberedStaff?.role || "Staff",
        job_title: String(auth.actor?.job_title || rememberedStaff?.job_title || "").trim()
      };
      window.localStorage.setItem(rememberedStaffKey, JSON.stringify(nextRememberedStaff));
      window.sessionStorage.removeItem(staffHandoffKey);
      setRememberedStaff(nextRememberedStaff);
      onLogin(auth);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function startCandidate(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const next = await api("/api/auth/candidate/start", {
        method: "POST",
        body: JSON.stringify({ email: candidateEmail })
      });
      setChallenge(next);
      setOtp("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyCandidate(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const auth = await api("/api/auth/candidate/verify", {
        method: "POST",
        body: JSON.stringify({ email: candidateEmail, otp })
      });
      onLogin(auth);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function setupTenant(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const auth = await api("/api/setup/tenant", {
        method: "POST",
        body: JSON.stringify(setup)
      });
      onSetupComplete(auth);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (setupStatus && !setupStatus.configured) {
    return (
      <main className="login-shell">
        <section className="login-panel setup-panel">
          <div className="brand large">
            <AcmeLogo subtitle="Enterprise installation" surface="light" />
          </div>
          <div className="login-copy">
            <h1>Create the first tenant</h1>
            <p>No demo data will be installed. This creates the tenant, primary company, admin user, adapter registry, feature flags, and active rules ranker metadata.</p>
          </div>
          {!setupStatus.setup_token_configured && (
            <div className="error-banner">Set RMM_SETUP_TOKEN on the API server before running enterprise setup.</div>
          )}
          <form className="login-form setup-form" onSubmit={setupTenant}>
            <label>Setup token<input type="password" value={setup.setup_token} onChange={(event) => setSetup({ ...setup, setup_token: event.target.value.trim() })} /></label>
            <label>Tenant code<input value={setup.tenant_code} onChange={(event) => setSetup({ ...setup, tenant_code: event.target.value })} /></label>
            <label>Tenant name<input value={setup.tenant_name} onChange={(event) => setSetup({ ...setup, tenant_name: event.target.value })} /></label>
            <label>Region<input value={setup.region} onChange={(event) => setSetup({ ...setup, region: event.target.value })} /></label>
            <label>Company name<input value={setup.company_name} onChange={(event) => setSetup({ ...setup, company_name: event.target.value })} /></label>
            <label>Country<input value={setup.country} onChange={(event) => setSetup({ ...setup, country: event.target.value })} /></label>
            <label>Currency<input value={setup.currency} onChange={(event) => setSetup({ ...setup, currency: event.target.value.toUpperCase() })} maxLength={3} /></label>
            <label>Divisional Manager name<input value={setup.admin_name} onChange={(event) => setSetup({ ...setup, admin_name: event.target.value })} /></label>
            <label>Divisional Manager email<input value={setup.admin_email} onChange={(event) => setSetup({ ...setup, admin_email: event.target.value })} /></label>
            <label>Initial password<input type="password" autoComplete="new-password" required value={setup.admin_password} onChange={(event) => setSetup({ ...setup, admin_password: event.target.value })} /></label>
            <button className="primary-button" type="submit" disabled={busy || !setupStatus.setup_token_configured}>
              {busy ? <Loader2 className="spin" size={16} /> : <ShieldCheck size={16} />}
              Install tenant
            </button>
          </form>
          {error && <div className="error-banner">{error}</div>}
        </section>
      </main>
    );
  }

  if (mode === "apply") {
    return <ApplicantPortal publicSite onStaffAccess={() => setMode("staff")} />;
  }

  return (
    <main className="login-shell">
      <section className={cx("login-panel", mode === "apply" && "applicant-login-panel")}>
        <div className="brand large login-brand">
          <AcmeLogo subtitle="Secure talent workspace" surface="light" fullBrand />
        </div>
        <div className="login-copy">
          <h1>Sign in to Recruitment Management</h1>
          <p>Staff access requires an active office email and password. Candidate access uses a one-time code delivered to the registered email address.</p>
        </div>
        <div className="login-access-control" role="group" aria-label="Choose access type">
          <button
            className={cx("login-staff-access", mode === "staff" && "active")}
            type="button"
            onClick={() => setMode("staff")}
          >
            {staffRoleDisplayName(rememberedStaff?.role, rememberedStaff?.job_title)}
          </button>
        </div>
        {mode === "staff" ? (
          <form className="login-form" onSubmit={staffLogin} autoComplete="on">
            {rememberedStaff ? (
              <>
                <input
                  className="password-manager-username"
                  type="email"
                  name="username"
                  autoComplete="username"
                  value={staffEmail}
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                />
                <div className="login-remembered-identity">
                  <span>{staffRoleDisplayName(rememberedStaff.role, rememberedStaff.job_title)}</span>
                  <strong>{rememberedStaff.email}</strong>
                </div>
              </>
            ) : (
              <label>Office email
                <input
                  ref={staffEmailInputRef}
                  type="email"
                  name="username"
                  autoComplete="username"
                  value={staffEmail}
                  onChange={(event) => setStaffEmail(event.target.value)}
                  required
                />
              </label>
            )}
            <label>Password
              <span className="password-input-shell">
                <input
                  ref={staffPasswordInputRef}
                  type={showStaffPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  value={staffPassword}
                  onChange={(event) => setStaffPassword(event.target.value)}
                />
                <button
                  className="password-visibility-toggle"
                  type="button"
                  onClick={() => setShowStaffPassword((visible) => !visible)}
                  aria-label={showStaffPassword ? "Hide password" : "Show password"}
                  title={showStaffPassword ? "Hide password" : "Show password"}
                >
                  {showStaffPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? <Loader2 className="spin" size={16} /> : <UserCheck size={16} />}
              Sign in
            </button>
          </form>
        ) : (
          <form className="login-form" onSubmit={challenge ? verifyCandidate : startCandidate}>
            <label>Candidate email
              <input value={candidateEmail} onChange={(event) => setCandidateEmail(event.target.value)} />
            </label>
            {challenge && <label>One-time code<input value={otp} onChange={(event) => setOtp(event.target.value)} /></label>}
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? <Loader2 className="spin" size={16} /> : <UserCheck size={16} />}
              {challenge ? "Verify code" : "Send code"}
            </button>
          </form>
        )}
        {error && <div className="error-banner">{error}</div>}
      </section>
    </main>
  );
}

function ApplicantPortal({ embedded = false, publicSite = false, onStaffAccess, onSubmitted }) {
  const [careers, setCareers] = useState(null);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [initialLink] = useState(() => ({
    postingId: Number(window.location.hash.match(/^#careers\/(\d+)/)?.[1]) || null,
    source: new URLSearchParams(window.location.search).get("source")
  }));
  const [selectedPostingId, setSelectedPostingId] = useState(initialLink.postingId);
  const [jobQuery, setJobQuery] = useState("");
  const [workModeFilter, setWorkModeFilter] = useState("All");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function loadJobs() {
    setLoadingJobs(true);
    setError("");
    try {
      const data = await api("/api/careers/jobs");
      setCareers(data);
      setSelectedPostingId((current) => current || data.jobs?.[0]?.posting_id || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingJobs(false);
    }
  }

  useEffect(() => {
    loadJobs();
  }, []);

  const jobs = careers?.jobs || [];
  const workModes = ["All", ...Array.from(new Set(jobs.map((job) => job.work_mode).filter(Boolean)))];
  const filteredJobs = jobs.filter((job) => {
    const haystack = [job.title, job.department, job.city, job.country, job.req_code, ...(job.required_skills || [])]
      .join(" ")
      .toLowerCase();
    const matchesQuery = !jobQuery.trim() || haystack.includes(jobQuery.trim().toLowerCase());
    const matchesMode = workModeFilter === "All" || job.work_mode === workModeFilter;
    return matchesQuery && matchesMode;
  });
  const selectedJob = jobs.find((job) => Number(job.posting_id) === Number(selectedPostingId))
    || (initialLink.postingId && Number(selectedPostingId) === initialLink.postingId ? null : filteredJobs[0]) || null;
  const departments = new Set(jobs.map((job) => job.department).filter(Boolean));
  const locations = new Set(jobs.map((job) => `${job.city}, ${job.country}`).filter((value) => value !== ", "));
  const portalStats = [
    { label: "Open roles", value: jobs.length, helper: "Published by Recruiter" },
    { label: "Departments", value: departments.size, helper: "Hiring teams" },
    { label: "Locations", value: locations.size, helper: "Career-site regions" }
  ];
  const intakeSteps = [
    { icon: BriefcaseBusiness, title: "Choose role", copy: "Browse published requisitions from the recruitment system." },
    { icon: FileUp, title: "Submit profile", copy: "Share contact details, salary context, skills, and CV." },
    { icon: ShieldCheck, title: "Consent captured", copy: "Your permission and document metadata are written to SQL." },
    { icon: ClipboardCheck, title: "Recruiter review", copy: "Recruiters see the application in candidates and pipeline." }
  ];

  function selectJob(job) {
    setSelectedPostingId(job.posting_id);
    window.location.hash = `careers/${job.posting_id}`;
    setResult(null);
    setError("");
  }

  async function submitApplication(event) {
    event.preventDefault();
    if (!selectedJob) return;
    setSubmitting(true);
    setError("");
    setResult(null);
    try {
      const formData = new FormData(event.currentTarget);
      formData.set("requisition_id", selectedJob.requisition_id);
      formData.set("posting_id", selectedJob.posting_id);
      if (initialLink.source && Number(selectedJob.posting_id) === initialLink.postingId) {
        formData.set("source", initialLink.source);
      }
      formData.set("currency", selectedJob.currency || "AED");
      const submitted = await apiForm("/api/careers/applications", formData);
      setResult(submitted);
      event.currentTarget.reset();
      await loadJobs();
      onSubmitted?.(submitted);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  const portalBody = (
      <div className="applicant-portal-board">
        {publicSite && (
          <div className="portal-stats" aria-label="Applicant portal status">
            {portalStats.map((item) => (
              <div className="portal-stat" key={item.label}>
                <strong>{item.value}</strong>
                <span>{item.label}</span>
                <small>{item.helper}</small>
              </div>
            ))}
          </div>
        )}
        <div className="portal-process-strip" aria-label="Application process">
          {intakeSteps.map((step, index) => {
            const Icon = step.icon;
            return (
              <div className="portal-process-step" key={step.title}>
                <div><Icon size={18} /></div>
                <span>Step {index + 1}</span>
                <strong>{step.title}</strong>
                <small>{step.copy}</small>
              </div>
            );
          })}
        </div>
        <div className="applicant-layout">
        <section className="panel applicant-jobs">
          <div className="panel-heading">
            <div>
              <span>{careers?.tenant?.name || "Careers"}</span>
              <h2>Open roles</h2>
            </div>
            <button className="icon-button" type="button" onClick={loadJobs} title="Refresh jobs">
              <Search size={17} />
            </button>
          </div>
          <div className="portal-filter-row">
            <label className="portal-search">
              <Search size={16} />
              <input value={jobQuery} onChange={(event) => setJobQuery(event.target.value)} placeholder="Search role, skill, city" />
            </label>
            <label className="portal-select">
              <Filter size={15} />
              <select value={workModeFilter} onChange={(event) => setWorkModeFilter(event.target.value)}>
                {workModes.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
              </select>
            </label>
          </div>
          {loadingJobs ? (
            <div className="page-loading compact"><Loader2 className="spin" /> Loading jobs</div>
          ) : jobs.length === 0 ? (
            <div className="portal-empty-state">
              <Megaphone size={24} />
              <h3>No published jobs yet</h3>
              <p>When a recruiter publishes a Career Site posting, it appears here automatically and the application form opens for that role.</p>
              <div className="portal-empty-note">
                <ShieldCheck size={16} />
                <span>This portal is connected to the recruitment backend, not a static page.</span>
              </div>
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="portal-empty-state compact">
              <Search size={22} />
              <h3>No matching roles</h3>
              <p>Try another keyword or work mode filter.</p>
            </div>
          ) : (
            <div className="job-card-list">
              {filteredJobs.map((job) => (
                <button
                  className={cx("job-card", selectedJob?.posting_id === job.posting_id && "active")}
                  key={job.posting_id}
                  onClick={() => selectJob(job)}
                  type="button"
                  aria-pressed={selectedJob?.posting_id === job.posting_id}
                >
                  <small>{job.req_code}</small>
                  <strong>{job.title}</strong>
                  <span>{job.department}</span>
                  <div className="job-card-meta">
                    <em>{job.city}, {job.country}</em>
                    <em>{job.work_mode}</em>
                    <em>{job.employment_type}</em>
                  </div>
                  <div className="tag-row">{job.required_skills.slice(0, 4).map((skill) => <em key={skill}>{skill}</em>)}</div>
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="panel applicant-form-panel">
          <div className="panel-heading">
            <div>
              <span>{selectedJob ? selectedJob.req_code : "Application"}</span>
              <h2>{selectedJob ? `Apply for ${selectedJob.title}` : "Application form"}</h2>
            </div>
            {selectedJob && <StatusPill value="Published" />}
          </div>
          {!loadingJobs && initialLink.postingId && !selectedJob && <p role="status">This posting is unavailable. Choose another open role to apply.</p>}
          {selectedJob ? (
            <form className="applicant-form" onSubmit={submitApplication} key={selectedJob.posting_id}>
              <div className="job-summary">
                <div className="job-summary-head">
                  <div>
                    <span>{selectedJob.department}</span>
                    <h3>{selectedJob.title}</h3>
                  </div>
                  <a className="small-action" href={`#careers/${selectedJob.posting_id}`}>
                    <Link2 size={14} />
                    Role link
                  </a>
                </div>
                <p>{selectedJob.jd_summary}</p>
                <div className="job-detail-grid">
                  <div><span>Location</span><strong>{selectedJob.city}, {selectedJob.country}</strong></div>
                  <div><span>Work mode</span><strong>{selectedJob.work_mode}</strong></div>
                  <div><span>Employment</span><strong>{selectedJob.employment_type}</strong></div>
                  <div><span>Reference</span><strong>{selectedJob.req_code}</strong></div>
                  <div><span>Grade / band</span><strong>{[selectedJob.grade, selectedJob.band].filter(Boolean).join(" - ") || "Not set"}</strong></div>
                  <div><span>Target start</span><strong>{formatDate(selectedJob.target_start_date)}</strong></div>
                  <div><span>Hiring SLA</span><strong>{selectedJob.sla_days || "Not set"} days</strong></div>
                  <div><span>Salary range</span><strong>{formatMoney(selectedJob.budget_min, selectedJob.currency)} - {formatMoney(selectedJob.budget_max, selectedJob.currency)}</strong></div>
                </div>
                <div className="job-requirements-panel">
                  <section>
                    <h4>Required skills</h4>
                    <div className="tag-row">{(selectedJob.required_skills || []).map((skill) => <em key={skill}>{skill}</em>)}</div>
                  </section>
                  <section>
                    <h4>Preferred profile</h4>
                    <div className="tag-row">{(selectedJob.nice_to_have || []).map((skill) => <em key={skill}>{skill}</em>)}</div>
                  </section>
                  <section>
                    <h4>Role overview</h4>
                    <p>This position sits in {selectedJob.department || "the hiring department"} and is planned for {selectedJob.city}, {selectedJob.country}. The applicant profile and CV will be matched against the required skills, work authorization, notice period, and salary expectations before recruiter review.</p>
                  </section>
                </div>
              </div>
              <div className="portal-form-intro">
                <FileUp size={18} />
                <div>
                  <strong>Application details</strong>
                  <span>These fields create candidate, document, consent, application event, and audit records.</span>
                </div>
              </div>
              <div className="form-grid">
                <label>Full name<input name="full_name" required minLength={2} /></label>
                <label>Email<input name="email" type="email" required /></label>
                <label>Phone<input name="phone" required minLength={6} /></label>
                <label>Nationality<input name="nationality" required /></label>
                <label>Current location<input name="location" required /></label>
                <label>Work authorization<input name="work_auth" required placeholder="UAE resident, transferable visa, etc." /></label>
                <label>Notice period days<input name="notice_period_days" type="number" min="0" max="365" defaultValue="30" required /></label>
                <label>Current salary<input name="current_ctc" type="number" min="0" /></label>
                <label>Expected salary<input name="expected_ctc" type="number" min="0" /></label>
                <label>Experience years<input name="experience_years" type="number" min="0" max="60" defaultValue="0" /></label>
                <label>LinkedIn URL<input name="linkedin_url" type="url" /></label>
                <label>Portfolio URL<input name="portfolio_url" type="url" /></label>
                <label className="wide">Skills<input name="skills" required placeholder="ERP, D365 FO, payroll, analytics" /></label>
                <label className="wide">Languages<input name="languages" required placeholder="English, Arabic" /></label>
                <label>Date of birth<input name="date_of_birth" type="date" /></label>
                <label className="wide">Resume / CV<input name="resume" type="file" accept=".pdf,.doc,.docx" required /></label>
                <label className="wide">Cover note<textarea name="cover_note" maxLength={1600} placeholder="Relevant achievements, availability, or relocation notes" /></label>
              </div>
              <label className="consent-row">
                <input name="consent" type="checkbox" value="true" required />
                <span>I consent to ACME Global Hub processing my application, resume, and recruitment communications for this role.</span>
              </label>
              {error && <div className="error-banner">{error}</div>}
              {result && (
                <div className="success-banner">
                  <Check size={17} />
                  <span>Application received: {result.application_ref}. Current stage: {result.stage}.</span>
                </div>
              )}
              <div className="modal-actions">
                <button type="button" onClick={() => setResult(null)}>Clear</button>
                <button className="primary-button" type="submit" disabled={submitting}>
                  {submitting ? <Loader2 className="spin" size={16} /> : <Send size={16} />}
                  Submit application
                </button>
              </div>
            </form>
          ) : (
            <div className="portal-ready-state">
              <FileUp size={28} />
              <h3>Application form is ready</h3>
              <p>Select a published role to open the resume upload and applicant questionnaire. Until a recruiter publishes a real role, this stays connected but closed.</p>
              <div className="portal-ready-grid">
                <div><ShieldCheck size={16} /><span>Consent tracking</span></div>
                <div><Database size={16} /><span>SQL application record</span></div>
                <div><Bell size={16} /><span>Email confirmation</span></div>
              </div>
            </div>
          )}
        </section>
      </div>
      </div>
  );

  if (publicSite) {
    return (
      <main className="career-site-shell">
        <header className="career-site-nav">
          <AcmeLogo surface="light" />
          <nav className="career-site-links" aria-label="Company navigation">
            <a href="#services">Services</a>
            <a href="#partners">Partners</a>
            <a href="#blogs">Blogs</a>
            <a href="#about">About Us</a>
            <a className="active" href="#careers">Careers</a>
          </nav>
          <div className="career-site-actions">
            {onStaffAccess && <button className="site-link-button" type="button" onClick={onStaffAccess}>Staff sign in</button>}
            <a className="site-cta" href="mailto:careers@acmeglobalhub.com">Get in Touch</a>
          </div>
        </header>
        <div className="career-site-rule" />
        <section className="career-hero">
          <div className="hero-kicker">
            <Sparkles size={15} />
            <span>WHY JOIN ACME GLOBAL HUB</span>
          </div>
          <h1>Build Your Career where <span>Technology Meets Impact</span></h1>
          <p>
            At ACME Global Hub, we believe in empowering our people to grow, innovate, and make a meaningful impact.
            Join a collaborative environment where talent is valued, ideas are encouraged, and continuous learning is supported.
          </p>
          <div className="career-benefits" aria-label="Career benefits">
            <article className="career-benefit-card">
              <div><Check size={24} /></div>
              <h2>Impactful Work</h2>
              <p>Your work creates real-world impact by solving meaningful problems for clients worldwide.</p>
            </article>
            <article className="career-benefit-card">
              <div><ShieldCheck size={24} /></div>
              <h2>Secure Future</h2>
              <p>Build long-term growth in a secure environment where careers advance with confidence.</p>
            </article>
            <article className="career-benefit-card">
              <div><BrainCircuit size={24} /></div>
              <h2>Continuous Learning</h2>
              <p>Grow with modern tools, mentoring, and technology-led work across enterprise teams.</p>
            </article>
            <article className="career-benefit-card">
              <div><Users size={24} /></div>
              <h2>Inclusive Teams</h2>
              <p>Collaborate with people who value ownership, clarity, and respectful execution.</p>
            </article>
          </div>
        </section>
        <section className="career-intake" id="open-roles">
          <div className="career-section-heading">
            <span>Current openings</span>
            <h2>Apply to open roles</h2>
            <p>Published roles are pulled from the recruitment system, and every application goes straight into the recruiter pipeline with resume, consent, and audit records intact.</p>
          </div>
          <div className="applicant-portal public-careers">
            {portalBody}
          </div>
        </section>
      </main>
    );
  }

  return (
    <div className={cx("applicant-portal", embedded && "embedded")}>
      {!embedded && (
        <ModuleHeader
          eyebrow="Public intake"
          title="Applicant Portal"
          description="Career-site entry point for published jobs, consent capture, resume intake, duplicate controls, and SQL-backed application creation."
        />
      )}
      {portalBody}
    </div>
  );
}

function Sidebar({ active, setActive, role, canReadAudit, open = false, onClose = () => {} }) {
  const items = visibleNavItems(role).filter((item) => item.key !== "audit" || canReadAudit);
  const itemByKey = Object.fromEntries(items.map((item) => [item.key, item]));
  const groupedItems = navSections
    .map((section) => ({ ...section, items: section.keys.map((key) => itemByKey[key]).filter(Boolean) }))
    .filter((section) => section.items.length);
  return (
    <aside id="rmm-sidebar" className={cx("sidebar", open && "open")} aria-label="RMM navigation">
      <div className="brand">
        <AcmeLogo fullBrand imageSrc="/acme-sidebar-logo.png" />
        <button className="icon-button sidebar-close" type="button" onClick={onClose} title="Close navigation">
          <X size={18} />
        </button>
      </div>
      <nav>
        {groupedItems.map((section) => (
          <div className="nav-section" key={section.label}>
            <span className="nav-section-label">{section.label}</span>
            {section.items.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  className={cx("nav-item", active === item.key && "active")}
                  key={item.key}
                  onClick={() => {
                    setActive(item.key);
                    onClose();
                  }}
                  type="button"
                  title={item.label}
                  aria-current={active === item.key ? "page" : undefined}
                >
                  <span className="nav-icon-frame" aria-hidden="true">
                    <Icon size={19} strokeWidth={2.15} />
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}

function CommandBar({ tenant, role, identityOptions = [], onIdentityChange, onReturnIdentity, identitySwitching = false, locale, setLocale, search, setSearch, onCreate, auth, onLogout, onNavigateRoute, active, onToggleNav, navOpen }) {
  const canCreate = role === "Admin" || role === "Recruiter";
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState({ notifications: [], unread_count: 0 });
  const [notificationFilter, setNotificationFilter] = useState("all");
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [localeMenuOpen, setLocaleMenuOpen] = useState(false);
  const notificationButtonRef = useRef(null);
  const notificationDrawerRef = useRef(null);
  const groupedResults = searchResults?.groups ? Object.entries(searchResults.groups).flatMap(([group, rows]) => rows.map((row) => ({ ...row, group }))) : [];
  const visibleNotifications = (notifications.notifications || []).filter((notification) => notificationFilter === "all" || !notification.read_at);
  const readableSearchGroup = (group) => ({
    requisitions: "Requisitions",
    candidates: "Candidates",
    applications: "Pipeline applications",
    interviews: "Interviews",
    preboarding: "Pre-boarding",
    offers: "Offers",
    job_postings: "Job postings",
    agencies: "Agencies",
    talent_pools: "Talent pools",
    service_clients: "Client accounts",
    service_requirements: "Client requirements",
    service_assignments: "Service assignments",
    service_submissions: "Client submissions",
    service_placements: "Placements",
    service_invoices: "Service invoices",
    integrations: "Integrations",
    audit: "Audit trail"
  }[group] || group.replaceAll("_", " "));

  useEffect(() => {
    if (!search.trim() || search.trim().length < 2) {
      setSearchResults(null);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearchBusy(true);
      try {
        setSearchResults(await globalSearch(search.trim()));
        setSearchOpen(true);
      } catch {
        setSearchResults({ groups: {} });
      } finally {
        setSearchBusy(false);
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [search]);

  useEffect(() => {
    let mounted = true;
    let timer = null;
    let pollTimer = null;
    async function refreshNotifications() {
      try {
        const next = await getNotifications();
        if (mounted) setNotifications(next);
      } catch {
        if (mounted) setNotifications((current) => ({ ...current, error: "Notifications unavailable" }));
      }
    }
    timer = window.setTimeout(refreshNotifications, 2500);
    pollTimer = window.setInterval(refreshNotifications, 60000);
    return () => {
      mounted = false;
      if (timer) window.clearTimeout(timer);
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, []);

  useEffect(() => {
    if (!notificationOpen) return undefined;

    function closeOnOutsidePointer(event) {
      const target = event.target;
      if (notificationDrawerRef.current?.contains(target) || notificationButtonRef.current?.contains(target)) return;
      setNotificationOpen(false);
    }

    function closeOnEscape(event) {
      if (event.key === "Escape") setNotificationOpen(false);
    }

    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [notificationOpen]);

  async function openNotifications() {
    setNotificationOpen((value) => !value);
    setUserMenuOpen(false);
    setLocaleMenuOpen(false);
    try {
      setNotifications(await getNotifications());
    } catch {
      setNotifications({ notifications: [], unread_count: 0, error: "Notifications unavailable" });
    }
  }

  async function openNotification(notification) {
    if (!notification.read_at) {
      await markNotificationRead(notification.id).catch(() => null);
    }
    setNotificationOpen(false);
    if (notification.route) onNavigateRoute(notification.route);
  }

  async function readAllNotifications() {
    await markAllNotificationsRead().catch(() => null);
    setNotifications(await getNotifications().catch(() => ({ notifications: [], unread_count: 0 })));
  }

  function openSearchResult(result) {
    setSearchOpen(false);
    setSearch("");
    onNavigateRoute(result.route);
  }

  return (
    <header className="command-bar">
      <button className="icon-button mobile-nav-toggle" type="button" onClick={onToggleNav} title="Open navigation" aria-controls="rmm-sidebar" aria-expanded={navOpen}>
        <Menu size={19} />
      </button>
      <div className="tenant-block">
        <span>{tenant?.region || "GCC/MEA"}</span>
        <strong>{tenant?.name === "ACME Global" ? "ACME Global Hub" : tenant?.name || "ACME Global Hub"}</strong>
      </div>
      <div className="global-search-wrap">
        <label className="search-box">
          <Search size={17} />
          <input
            aria-label="Search workspace"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onFocus={() => setSearchOpen(Boolean(groupedResults.length))}
            onKeyDown={(event) => {
              if (event.key === "Escape") setSearchOpen(false);
            if (event.key === "Enter" && groupedResults[0]) openSearchResult(groupedResults[0]);
          }}
            placeholder="Search workspace"
          />
          {searchBusy && <Loader2 className="spin" size={15} />}
        </label>
        {searchOpen && search.trim().length >= 2 && (
          <div className="search-results-popover" role="listbox">
            {groupedResults.length ? groupedResults.slice(0, 18).map((result) => (
              <button key={`${result.type}-${result.id}`} type="button" onClick={() => openSearchResult(result)}>
                <span>{result.label}</span>
                <small>{readableSearchGroup(result.group)}{result.subtitle ? ` - ${result.subtitle}` : ""}</small>
              </button>
            )) : (
              <div className="empty-popover">No matching records across this tenant</div>
            )}
          </div>
        )}
      </div>
      {auth?.impersonation?.active ? (
        <div className="header-role-select command-account command-account-maintenance" title={`Maintenance access by ${auth.impersonation.admin?.full_name || "Super Admin"}`}>
          <span>Maintenance view</span>
          <strong>{auth?.actor?.full_name || auth?.actor?.email}</strong>
          <button type="button" className="text-action" onClick={onReturnIdentity} disabled={identitySwitching}>
            Return to Super Admin
          </button>
        </div>
      ) : onIdentityChange ? (
        <label className="header-role-select command-account command-account-maintenance" title="Super Admin maintenance access">
          <span>Maintenance account</span>
          <select
            value={auth?.actor?.id || ""}
            onChange={(event) => onIdentityChange(event.target.value)}
            disabled={identitySwitching}
          >
            {identityOptions.filter((identity) => identity.status === "active" && identity.tenant_status === "active").map((identity) => (
              <option value={identity.id} key={identity.id}>
                {identity.full_name} - {identity.job_title || (identity.role === "Admin" ? "Super Admin" : identity.role)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="header-role-select command-account" title={auth?.actor?.email || "Signed-in staff user"}>
          <span>User</span>
          <strong>{auth?.actor?.full_name || auth?.actor?.email || "Staff"}</strong>
        </div>
      )}
      <div className="command-actions">
        <button
          className="icon-button"
          type="button"
          onClick={() => {
            setLocaleMenuOpen((value) => !value);
            setNotificationOpen(false);
            setUserMenuOpen(false);
          }}
          title="Language and tenant region"
          aria-expanded={localeMenuOpen}
        >
          <Globe2 size={18} />
        </button>
        <button ref={notificationButtonRef} className="icon-button notification-button" type="button" title="Notifications" onClick={openNotifications} aria-expanded={notificationOpen}>
          <Bell size={18} />
          {notifications.unread_count ? <span>{notifications.unread_count}</span> : null}
        </button>
        <button className="icon-button" type="button" title={`Signed in as ${auth?.actor?.full_name || auth?.actor?.email || "user"}`} onClick={() => { setUserMenuOpen((value) => !value); setNotificationOpen(false); setLocaleMenuOpen(false); }} aria-expanded={userMenuOpen}>
          <UserCheck size={18} />
        </button>
      </div>
      {canCreate && active === "command" && <button className="secondary-button quick-create-button" type="button" aria-label="Quick create" onClick={onCreate}>
        <Plus size={17} />
        <span>Quick create</span>
      </button>}
      {localeMenuOpen && (
        <div className="header-drawer locale-menu">
          <div className="drawer-head">
            <strong>Language and region</strong>
            <StatusPill value={tenant?.region || "GCC/MEA"} />
          </div>
          <div className="locale-option-grid">
            {[
              ["en", "English", "Left-to-right workspace"],
              ["ar", "Arabic", "Right-to-left preview"]
            ].map(([value, label, helper]) => (
              <button className={cx("locale-option", locale === value && "active")} key={value} onClick={() => chooseLocale(value)} type="button">
                <strong>{label}</strong>
                <span>{helper}</span>
              </button>
            ))}
          </div>
          <button className="text-action drawer-wide-action" type="button" onClick={() => { setLocaleMenuOpen(false); onNavigateRoute?.("/app/admin"); }}>
            <Settings size={15} />
            Open tenant settings
          </button>
          <button className="text-action drawer-wide-action" type="button" onClick={() => { setLocaleMenuOpen(false); onNavigateRoute?.("/app/integrations"); }}>
            <Globe2 size={15} />
            Open integration status
          </button>
        </div>
      )}
      {notificationOpen && (
        <div ref={notificationDrawerRef} className="header-drawer notifications-drawer" role="dialog" aria-label="Notification centre">
          <div className="drawer-head">
            <strong>Notifications</strong>
            <button className="text-action" type="button" onClick={readAllNotifications}>Mark all read</button>
          </div>
          <div className="notification-filter" aria-label="Filter notifications">
            <button type="button" className={notificationFilter === "all" ? "active" : ""} aria-pressed={notificationFilter === "all"} onClick={() => setNotificationFilter("all")}>All</button>
            <button type="button" className={notificationFilter === "unread" ? "active" : ""} aria-pressed={notificationFilter === "unread"} onClick={() => setNotificationFilter("unread")}>Unread ({notifications.unread_count || 0})</button>
          </div>
          {visibleNotifications.length ? visibleNotifications.map((notification) => (
            <button className={cx("notification-row", !notification.read_at && "unread")} type="button" key={notification.id} onClick={() => openNotification(notification)}>
              <strong>{notification.title}</strong>
              <span>{notification.body}</span>
              <small>{notification.severity}</small>
            </button>
          )) : (
            <p className="empty-popover">{notificationFilter === "unread" ? "No unread notifications" : "No notifications"}</p>
          )}
        </div>
      )}
      {userMenuOpen && (
        <div className="header-drawer user-menu">
          <strong>{auth?.actor?.full_name || auth?.actor?.email || "Signed in user"}</strong>
          <span>{auth?.actor?.job_title || (role === "Admin" ? "Super Admin" : role)}{auth?.actor?.job_title && auth.actor.job_title !== role ? ` · ${role}` : ""} - {tenant?.name || "Tenant"}</span>
          <small>Session managed by secure server cookies</small>
          <button className="text-action drawer-wide-action" type="button" onClick={() => { setUserMenuOpen(false); onNavigateRoute?.("/app/admin"); }}>
            <UserCheck size={15} />
            Profile and access
          </button>
          {["Admin", "Divisional Manager"].includes(auth?.role) && (
            <button className="text-action drawer-wide-action" type="button" onClick={() => { setUserMenuOpen(false); onNavigateRoute?.("/app/audit"); }}>
              <ShieldCheck size={15} />
              Session audit
            </button>
          )}
          <button className="danger-action" type="button" onClick={onLogout}>Sign out</button>
        </div>
      )}
    </header>
  );
}

function Metric({ icon: Icon, label, value, helper, tone, selected, onSelect }) {
  return (
    <button className={cx("metric", tone, selected && "selected")} type="button" aria-pressed={selected} onClick={onSelect}>
      <div className="metric-icon"><Icon size={19} /></div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>{helper}</small>
      </div>
    </button>
  );
}

function metricInsightRows(items, mapper) {
  return items.slice(0, 5).map(mapper);
}

function buildMetricInsights({ metrics = {}, requisitions = [], reports = {}, aiInsights = {} }) {
  const openReqs = requisitions.filter((req) => req.status === "Open");
  const pendingReqs = requisitions.filter((req) => Number(req.pending_approvals || 0) > 0 || req.status === "Pending Approval");
  const slaPredictions = aiInsights.sla_predictions || [];
  const slaRisks = slaPredictions.filter((item) => item.risk === "High" || item.risk === "Medium");
  const offerPredictions = aiInsights.offer_predictions || [];
  const riskyOffers = offerPredictions.filter((item) => item.acceptance_risk !== "Low");
  const activeStages = (reports.byStage || []).filter((stage) => stage.count > 0);
  const sourceRows = reports.sources || [];
  const totalCandidates = sourceRows.reduce((sum, source) => sum + Number(source.candidates || 0), 0);
  const strongestSource = [...sourceRows].sort((a, b) => Number(b.avg_score || 0) - Number(a.avg_score || 0))[0];
  const highestDemandReq = [...openReqs].sort((a, b) => Number(b.submitted_candidates || 0) - Number(a.submitted_candidates || 0))[0];

  return [
    {
      id: "open_requisitions",
      icon: BriefcaseBusiness,
      label: "Open requisitions",
      value: metrics.open_requisitions ?? 0,
      helper: "Approved hiring demand",
      title: "Open hiring demand",
      status: `${openReqs.length} live roles`,
      summary: openReqs.length
        ? `${highestDemandReq?.req_code || "Top role"} has the highest active candidate volume. Use this view to decide recruiter capacity, sourcing focus, and roles that need publishing refresh.`
        : "There are no open requisitions right now. New hiring demand will appear here after approval.",
      stats: [
        { label: "Live openings", value: openReqs.reduce((sum, req) => sum + Number(req.openings || 0), 0) },
        { label: "Submitted CVs", value: openReqs.reduce((sum, req) => sum + Number(req.submitted_candidates || 0), 0) },
        { label: "At-risk roles", value: openReqs.filter((req) => req.sla_health === "At Risk").length }
      ],
      rows: metricInsightRows(openReqs, (req) => ({
        title: `${req.req_code} - ${req.title}`,
        meta: `${req.department_name || "Department"} - ${req.location_name || req.city || "Location"} - ${req.days_open}/${req.sla_days} SLA days`,
        status: req.sla_health,
        value: `${req.submitted_candidates || 0} applicants`,
        target: `/app/requisitions/${req.id}`
      })),
      recommendations: ["Refresh sourcing for older roles first.", "Check whether open roles have draft postings on all approved channels.", "Run CV optimizer for high-volume roles before shortlisting."],
      actions: [{ label: "View requisition list", target: "requisitions" }]
    },
    {
      id: "pending_approvals",
      icon: ClipboardCheck,
      label: "Pending approvals",
      value: metrics.pending_approvals ?? 0,
      helper: "Reqs and offers",
      tone: "amber",
      title: "Approval work queue",
      status: `${metrics.pending_approvals ?? 0} pending items`,
      summary: pendingReqs.length
        ? "These requisitions or offer actions are waiting on approval. The owner should remove approval holds before publishing, interviewing, or issuing offers."
        : "No requisition approvals are blocking the visible hiring queue. Offer approvals may still appear inside the Offers module when created.",
      stats: [
        { label: "Req approval holds", value: pendingReqs.length },
        { label: "Open reqs affected", value: pendingReqs.filter((req) => req.status === "Open").length },
        { label: "Total pending", value: metrics.pending_approvals ?? 0 }
      ],
      rows: metricInsightRows(pendingReqs, (req) => ({
        title: `${req.req_code} - ${req.title}`,
        meta: `${req.pending_approvals || 0} approval steps pending - ${req.hiring_manager_name || "Hiring manager"}`,
        status: req.status,
        value: `${req.days_open}d open`,
        target: `/app/requisitions/${req.id}`
      })),
      recommendations: ["Chase the approval owner before SLA pressure builds.", "Prioritize approvals tied to near target-start dates.", "Separate budget approval blockers from hiring-manager workflow blockers."],
      actions: [{ label: "Review approvals", target: "requisitions" }, { label: "Check offers", target: "offers" }]
    },
    {
      id: "sla_risk",
      icon: AlertTriangle,
      label: "SLA risk",
      value: metrics.sla_risk ?? 0,
      helper: "Aging or target pressure",
      tone: "red",
      title: "SLA pressure",
      status: `${metrics.sla_risk ?? 0} at risk`,
      summary: slaRisks.length
        ? "These requisitions are consuming SLA time or are blocked by approval. The owner should act before aging affects divisional confidence."
        : "No high SLA risk is currently flagged. Continue monitoring roles close to 65% of their SLA target.",
      stats: [
        { label: "High/medium risks", value: slaRisks.length },
        { label: "High risks", value: slaRisks.filter((item) => item.risk === "High").length },
        { label: "Tracked roles", value: slaPredictions.length }
      ],
      rows: metricInsightRows(slaRisks, (item) => ({
        title: `${item.req_code} - ${item.title}`,
        meta: item.reason,
        status: item.risk === "High" ? "At Risk" : "Pending",
        value: item.recommended_action,
        target: "ai-insights"
      })),
      recommendations: ["Escalate recruiter capacity for high-risk roles.", "Refresh source channels where applicant volume is low.", "Use the AI hiring brief to summarize today's urgent risks."],
      actions: [{ label: "Open AI risk brief", target: "ai-insights" }, { label: "View pipeline", target: "pipeline" }]
    },
    {
      id: "avg_time_to_fill",
      icon: CalendarClock,
      label: "Avg time to fill",
      value: `${metrics.avg_time_to_fill ?? 0}d`,
      helper: "Approval to acceptance",
      title: "Time-to-fill signal",
      status: `${metrics.avg_time_to_fill ?? 0} days`,
      summary: "This shows the current average hiring cycle from approval to accepted offer. Use it to spot slow approvals, interview bottlenecks, and offer delays.",
      stats: [
        { label: "Average", value: `${metrics.avg_time_to_fill ?? 0}d` },
        { label: "Active stages", value: activeStages.length },
        { label: "Candidates", value: totalCandidates }
      ],
      rows: metricInsightRows(activeStages, (stage) => ({
        title: stage.stage,
        meta: "Current active pipeline stage volume",
        status: stage.count > 10 ? "Capacity watch" : "Healthy",
        value: `${stage.count} candidates`,
        target: "pipeline"
      })),
      recommendations: ["Watch stages with the largest volume for bottlenecks.", "Move interview feedback quickly to avoid cycle-time drift.", "Review approval holds before they become source or offer delays."],
      actions: [{ label: "Open analytics", target: "analytics" }, { label: "Review interviews", target: "interviews" }]
    },
    {
      id: "offer_acceptance",
      icon: FileSignature,
      label: "Offer acceptance",
      value: `${metrics.offer_acceptance ?? 0}%`,
      helper: "Accepted vs declined",
      tone: "green",
      title: "Offer acceptance health",
      status: `${metrics.offer_acceptance ?? 0}% accepted`,
      summary: riskyOffers.length
        ? "Some offers have variance or approval friction that could reduce acceptance confidence. Review compensation and signature follow-up before expiry."
        : "Offer acceptance is healthy in the current data. Keep monitoring compensation variance, expiry dates, and candidate response time.",
      stats: [
        { label: "Acceptance", value: `${metrics.offer_acceptance ?? 0}%` },
        { label: "Risk offers", value: riskyOffers.length },
        { label: "Predicted offers", value: offerPredictions.length }
      ],
      rows: metricInsightRows(offerPredictions, (offer) => ({
        title: `${offer.candidate_name} - ${offer.req_code}`,
        meta: offer.reason,
        status: offer.acceptance_risk === "Low" ? "Healthy" : "Pending",
        value: `${offer.acceptance_risk} risk`,
        target: "offers"
      })),
      recommendations: ["Resolve compensation variance before sending signatures.", "Use communication drafts for expiring offers.", "Escalate pending finance approval on high-fit candidates."],
      actions: [{ label: "Open offers", target: "offers" }]
    },
    {
      id: "active_candidates",
      icon: Users,
      label: "Active candidates",
      value: metrics.active_candidates ?? 0,
      helper: "In live pipelines",
      title: "Active candidate pool",
      status: `${metrics.active_candidates ?? 0} in pipeline`,
      summary: strongestSource
        ? `${strongestSource.source} is currently the strongest source by average score. Use this panel to inspect source quality and pipeline concentration.`
        : "Active candidates appear here after applicants enter live pipelines.",
      stats: [
        { label: "Active candidates", value: metrics.active_candidates ?? 0 },
        { label: "Sources", value: sourceRows.length },
        { label: "Top source", value: strongestSource?.source || "Pending" }
      ],
      rows: metricInsightRows(sourceRows, (source) => ({
        title: source.source,
        meta: `${source.interview_rate}% reached interview stage - avg score ${source.avg_score}`,
        status: source.interview_rate >= 35 ? "Healthy" : "Watch",
        value: `${source.candidates} candidates`,
        target: "candidates"
      })),
      recommendations: ["Use source quality, not just applicant volume, for channel spend.", "Open candidate records to review skills and duplicate signals.", "Run semantic search when searching across roles."],
      actions: [{ label: "Open candidates", target: "candidates" }, { label: "Open pipeline", target: "pipeline" }]
    }
  ];
}

function MetricInsightPanel({ insight, onNavigate }) {
  if (!insight) return null;
  return (
    <section className="metric-insight-panel panel">
      <div className="metric-insight-copy">
        <div className="panel-heading">
          <div>
            <span>Selected KPI</span>
            <h2>{insight.title}</h2>
          </div>
          <StatusPill value={insight.status} />
        </div>
        <p>{insight.summary}</p>
        <div className="metric-insight-stats">
          {insight.stats.map((stat) => (
            <div key={stat.label}>
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          ))}
        </div>
        <div className="metric-insight-actions">
          {insight.actions.map((action) => (
            <button className="small-action" type="button" key={action.label} onClick={() => onNavigate(action.target)}>
              {action.label}
            </button>
          ))}
        </div>
      </div>
      <div className="metric-insight-list">
        <h3>Records behind this number</h3>
        {insight.rows.length ? insight.rows.map((row) => (
          <button className="metric-insight-row" type="button" key={`${row.title}-${row.value}`} onClick={() => row.target && onNavigate(row.target)}>
            <div>
              <strong>{row.title}</strong>
              <span>{row.meta}</span>
            </div>
            <div>
              <StatusPill value={row.status} />
              <small>{row.value}</small>
            </div>
          </button>
        )) : <p className="muted-copy">No live records currently match this KPI.</p>}
        <h3>Recommended recruitment actions</h3>
        <ul className="metric-recommendations">
          {insight.recommendations.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </div>
    </section>
  );
}

function MetricsStrip({ metrics, bootstrap, onNavigate }) {
  const insights = buildMetricInsights({
    metrics,
    requisitions: bootstrap?.requisitions || [],
    reports: bootstrap?.reports || {},
    aiInsights: bootstrap?.aiInsights || {}
  });
  const [selectedInsightId, setSelectedInsightId] = useState(insights[0]?.id || "open_requisitions");
  const selectedInsight = insights.find((insight) => insight.id === selectedInsightId) || insights[0];

  return (
    <>
      <div className="metrics-strip">
        {insights.map((insight) => (
          <Metric
            key={insight.id}
            icon={insight.icon}
            label={insight.label}
            value={insight.value}
            helper={insight.helper}
            tone={insight.tone}
            selected={selectedInsight?.id === insight.id}
            onSelect={() => setSelectedInsightId(insight.id)}
          />
        ))}
      </div>
      <MetricInsightPanel insight={selectedInsight} onNavigate={onNavigate} />
    </>
  );
}

function RecentRequisitionsPanel({ items = [], pendingSummary, onNavigate }) {
  const rows = items.slice(0, 8);
  const oldest = pendingSummary?.oldest;
  return (
    <section className="panel recent-requisitions-panel">
      <div className="panel-heading">
        <div>
          <span>Persisted hiring demand</span>
          <h2>Recent Requisitions</h2>
        </div>
        <button className="text-action" type="button" onClick={() => onNavigate("requisitions")}>View all</button>
      </div>
      <div className="pending-approval-card" role="status">
        <div>
          <span>Pending Approval Requisitions</span>
          <strong>{pendingSummary?.count || 0}</strong>
        </div>
        <p>{oldest ? `${oldest.req_code} is the oldest pending request, owned by ${oldest.hiring_manager || "the hiring manager"}.` : "No requisitions are waiting for approval right now."}</p>
        {oldest && <button type="button" onClick={() => onNavigate(`/app/requisitions/${oldest.id}`)}>Open oldest</button>}
      </div>
      {rows.length ? (
        <div className="recent-requisition-list" role="list">
          {rows.map((req) => (
            <button className="recent-requisition-row" type="button" key={req.id} onClick={() => onNavigate(`/app/requisitions/${req.id}`)} role="listitem">
              <div>
                <strong>{req.req_code}</strong>
                <span>{req.title}</span>
              </div>
              <div>
                <span>{req.department}</span>
                <small>{req.city}, {req.country}</small>
              </div>
              <div>
                <span>{req.openings} opening{Number(req.openings) === 1 ? "" : "s"}</span>
                <small>{req.hiring_manager} / {req.recruiter}</small>
              </div>
              <div>
                <StatusPill value={req.status} />
                <small>{formatDate(req.created_at)} - {req.pending_approvals || 0}/{(req.approval_route || []).length || 3} pending</small>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty-state compact">
          <BriefcaseBusiness size={22} />
          <p>No requisitions have been created yet. Use Quick create or the Requisitions page to route the first hiring request.</p>
        </div>
      )}
    </section>
  );
}

function PlannerSummaryPanel({ summary = {}, onNavigate }) {
  const metrics = [
    { label: "Tasks due today", value: summary.tasks_due_today || 0, route: "/app/planner?view=tasks&filter=today" },
    { label: "Overdue tasks", value: summary.overdue_tasks || 0, route: "/app/planner?view=tasks&filter=overdue" },
    { label: "Meetings today", value: summary.meetings_today || 0, route: "/app/planner?view=meetings&date=today" },
    { label: "Interviews requiring scheduling", value: summary.interviews_awaiting_scheduling || 0, route: "/app/planner?view=interviews&status=needs-scheduling" },
    { label: "Upcoming offer expiries", value: summary.upcoming_offer_expiries || 0, route: "/app/planner?view=calendar&event_type=Offer%20expiry" }
  ];
  return (
    <section className="panel planner-command-panel">
      <div className="panel-heading">
        <div>
          <span>Recruitment productivity</span>
          <h2>Planner Summary</h2>
        </div>
        <button className="text-action" type="button" onClick={() => onNavigate("/app/planner")}>Open planner</button>
      </div>
      <div className="planner-command-grid">
        {metrics.map((metric) => (
          <button className="planner-command-card" type="button" key={metric.label} onClick={() => onNavigate(metric.route)}>
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
          </button>
        ))}
      </div>
    </section>
  );
}

function ActionCardLink({ action, onNavigate, className = "" }) {
  const href = action.route || routeForActionTarget(action.target);
  if (!href) {
    return (
      <article className={cx("action-card", "informational", className)}>
        <span className="action-card__title">{action.title}</span>
        <small className="action-card__description">{action.description || action.copy}</small>
      </article>
    );
  }
  return (
    <a
      className={cx("action-card", className)}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        onNavigate?.(href);
      }}
    >
      <ArrowRight size={17} />
      <span className="action-card__title">{action.title}</span>
      <small className="action-card__description">{action.description || action.copy}</small>
    </a>
  );
}

function RoleWorkspacePanel({ role, bootstrap, onNavigate }) {
  const profile = roleProfile(role);
  const metrics = bootstrap?.metrics || {};
  const focusRows = profile.focus || profile.cards || [];
  const enrichedFocus = focusRows.map((item) => {
    if (item.label === "Open demand") return { ...item, value: metrics.open_requisitions ?? item.value };
    if (item.label === "Active candidates") return { ...item, value: metrics.active_candidates ?? item.value };
    if (item.label === "Offer approvals") return { ...item, value: metrics.pending_approvals ?? item.value };
    if (item.label === "Interview queue") return { ...item, value: bootstrap?.aiInsights?.screening_queue?.pending_interview_feedback ?? item.value };
    if (item.label === "Open roles") return { ...item, value: metrics.open_requisitions ?? item.value };
    return item;
  });

  return (
    <section className="role-workspace-panel panel">
      <div className="role-workspace-head">
        <div>
          <span>{profile.eyebrow || "Role workspace"}</span>
          <h2>{profile.title || `${role} Workspace`}</h2>
          <p>{profile.description || profile.summary}</p>
        </div>
        <StatusPill value={role} />
      </div>
      <div className="role-focus-grid">
        {enrichedFocus.map((item) => (
          <div key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
            <small>{item.helper}</small>
          </div>
        ))}
      </div>
      <div className="role-task-grid">
        {profile.tasks.map((task) => (
          <ActionCardLink
            key={task.title}
            action={{ ...task, route: routeForActionTarget(task.target), description: task.copy }}
            className="role-task-card"
            onNavigate={onNavigate}
          />
        ))}
      </div>
      <AiAgentLaunchpad bootstrap={bootstrap} onNavigate={onNavigate} compact />
    </section>
  );
}

const dashboardWidgetDefaults = { roleWorkspace: true, metrics: true, planner: true, recent: true };

function WorkspaceUxControls({ role, preferences, onPreferencesChange, savedViews, onSaveView, onApplyView, onDeleteView, onOpenGuide }) {
  const [open, setOpen] = useState(false);
  const [viewName, setViewName] = useState("");
  return (
    <section className="workspace-ux-controls panel" aria-label="Personal workspace controls">
      <div>
        <span>Personal workspace</span>
        <strong>{role} dashboard</strong>
      </div>
      <button className="small-action" type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}><Settings size={15} /> Customize</button>
      <button className="small-action" type="button" onClick={onOpenGuide}><Info size={15} /> Role guide</button>
      {open && (
        <div className="workspace-ux-menu">
          <fieldset>
            <legend>Visible dashboard widgets</legend>
            {[["roleWorkspace", "Role workspace"], ["metrics", "KPI details"], ["planner", "Planner summary"], ["recent", "Recent requisitions"]].map(([key, label]) => (
              <label key={key}><input type="checkbox" checked={preferences[key] !== false} onChange={(event) => onPreferencesChange({ ...preferences, [key]: event.target.checked })} /> {label}</label>
            ))}
          </fieldset>
          <div className="saved-view-editor">
            <label>Save current module and filters<input value={viewName} maxLength={60} placeholder="My daily review" onChange={(event) => setViewName(event.target.value)} /></label>
            <button className="small-action" type="button" disabled={!viewName.trim()} onClick={() => { onSaveView(viewName.trim()); setViewName(""); }}>Save view</button>
          </div>
          {!!savedViews.length && <div className="saved-view-list">{savedViews.map((view) => <div key={view.id}><button type="button" onClick={() => onApplyView(view)}>{view.name}</button><button type="button" aria-label={`Delete ${view.name}`} onClick={() => onDeleteView(view.id)}><X size={14} /></button></div>)}</div>}
        </div>
      )}
    </section>
  );
}

function RoleOnboarding({ role, open, onClose }) {
  const closeButtonRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    closeButtonRef.current?.focus();
    function closeOnEscape(event) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose, open]);
  if (!open) return null;
  const steps = {
    Admin: ["Review system health and access", "Use maintenance view only when troubleshooting", "Monitor audit and integration readiness"],
    "Divisional Manager": ["Review client and requisition approvals", "Assign accountable Sales and Recruiter owners", "Monitor SLA and delivery exceptions"],
    Sales: ["Manage assigned clients", "Send approved requirements for recruiter delivery", "Forward completed candidate packets to clients"],
    Recruiter: ["Open assigned requisitions", "Screen and document candidate evidence", "Submit completed profiles to Sales handoff"]
  }[role] || ["Open your assigned queue", "Complete required workflow evidence", "Use notifications to follow pending actions"];
  return (
    <div className="ux-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="ux-modal" role="dialog" aria-modal="true" aria-labelledby="role-guide-title">
        <button ref={closeButtonRef} className="icon-button ux-modal-close" type="button" aria-label="Close role guide" onClick={onClose}><X size={18} /></button>
        <span>Guided onboarding</span><h2 id="role-guide-title">Start as {role}</h2>
        <ol>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
        <p>Your saved views, dashboard widgets and notification filter stay personal to this browser account.</p>
        <button className="primary-button" type="button" onClick={onClose}>Got it</button>
      </section>
    </div>
  );
}

function AiAgentLaunchpad({ bootstrap, onNavigate, compact = false }) {
  const agents = bootstrap?.aiInsights?.recruitment_agents || {};
  const automation = bootstrap?.aiInsights?.ai_screening_automation || {};
  const runs = agents.runs || [];
  const latestInterviewRun = runs.find((run) => run.agent_type === "ai_technical_interview");
  const actions = [
    {
      title: "Send WhatsApp screening",
      copy: "Open the actual WhatsApp screening sender and delivery receipt.",
      target: "/app/ai-screening-tests",
      icon: Send
    },
    {
      title: "Queue screening test",
      copy: "Create the screening assessment and recruiter review task.",
      target: "/app/ai-screening-tests",
      icon: ClipboardList
    },
    {
      title: "Send AI interview",
      copy: "Send the candidate web interview link or WhatsApp interview message.",
      target: "/app/ai-interview-calls",
      icon: PhoneCall
    },
    {
      title: "Open agent cockpit",
      copy: "View replies, handoffs, scorecards, reminders, KPIs, and question bank import.",
      target: "/app/ai-insights",
      icon: BrainCircuit
    }
  ];
  return (
    <section className={cx("role-workspace-panel panel ai-agent-launchpad", compact && "compact")}>
      <div className="role-workspace-head">
        <div>
          <span>AI recruitment agents</span>
          <h2>Actual screening and interview actions</h2>
          <p>These are the live entry points for the agent work: WhatsApp screening, AI screening tests, AI technical interview links/calls, candidate replies, scorecards, and human review decisions.</p>
        </div>
        <StatusPill value={`${runs.length || 0} agent runs`} />
      </div>
      <div className="role-focus-grid">
        <button className="planner-command-card" type="button" onClick={() => onNavigate?.("/app/ai-screening-tests")}>
          <span>AI-ready candidates</span>
          <strong>{automation.candidates?.length || 0}</strong>
          <small>Available for screening/test/interview send</small>
        </button>
        <button className="planner-command-card" type="button" onClick={() => onNavigate?.("/app/ai-insights")}>
          <span>Screening active</span>
          <strong>{agents.totals?.screening_active || 0}</strong>
          <small>WhatsApp screening conversations</small>
        </button>
        <button className="planner-command-card" type="button" onClick={() => onNavigate?.("/app/ai-interview-calls")}>
          <span>Interviews active</span>
          <strong>{agents.totals?.interview_active || 0}</strong>
          <small>AI technical interview sessions</small>
        </button>
        <button className="planner-command-card" type="button" onClick={() => onNavigate?.("/app/ai-insights")}>
          <span>Human review</span>
          <strong>{agents.operational_queue?.open_review_tasks || 0}</strong>
          <small>Open agent review tasks</small>
        </button>
      </div>
      <div className="role-task-grid">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <button className="role-task-card action-card" key={action.title} type="button" onClick={() => onNavigate?.(action.target)}>
              <Icon size={17} />
              <span className="action-card__title">{action.title}</span>
              <small className="action-card__description">{action.copy}</small>
            </button>
          );
        })}
      </div>
      {latestInterviewRun && (
        <div className="recruiter-command-note">
          <div>
            <span>Latest candidate AI interview</span>
            <h3>{latestInterviewRun.candidate_name || "Candidate"} - {latestInterviewRun.current_step?.replaceAll("_", " ") || latestInterviewRun.status}</h3>
          </div>
          <button className="small-action" type="button" onClick={() => window.open(`/candidate/ai-interview/${latestInterviewRun.id}`, "_blank", "noopener,noreferrer")}>
            Open candidate interview link
          </button>
        </div>
      )}
    </section>
  );
}

function SalesCommandCenter({ bootstrap, onNavigate }) {
  const service = bootstrap?.recruitmentServices || {};
  const records = service.foundation_records || {};
  const summary = service.summary || {};
  const clients = records.clients || [];
  const requirements = records.requirements || [];
  const assignments = records.assignments || [];
  const submissions = records.submissions || [];
  const placements = records.placements || [];
  const invoices = records.invoices || [];
  const pendingRequirements = requirements.filter((item) => ["Draft", "Intake", "Qualified", "Submitted", "Clarification Required"].includes(item.status));
  const assignmentReady = records.assignmentQueue || [];
  const activeClients = clients.filter((item) => item.status === "Active");
  const clientReview = submissions.filter((item) => ["Submitted", "Client Review", "Shortlist", "Request Interview"].includes(item.status));
  const joinedPlacements = placements.filter((item) => ["Joined", "Billing Ready", "Billing Initiated"].includes(item.status));
  const openInvoices = invoices.filter((item) => !["Paid", "Cancelled", "Written Off"].includes(item.status));
  const tiles = [
    { label: "My clients", value: activeClients.length || summary.service_clients || clients.length || 0, helper: "Assigned active accounts", target: "client-accounts" },
    { label: "My requisitions", value: requirements.length || summary.service_requirements || 0, helper: "Client demand owned by Sales", target: "client-requirements" },
    { label: "Ready to assign", value: assignmentReady.length, helper: "DM-approved requisitions awaiting recruiter allocation", target: "service-assignments" },
    { label: "Client review", value: clientReview.length || summary.service_submissions || 0, helper: "Shortlists and client-facing packets", target: "client-submissions" },
    { label: "Joining / finance", value: joinedPlacements.length, helper: "Joined placements to notify Finance", target: "placement-finance" },
    { label: "Open revenue", value: openInvoices.length || summary.open_service_invoices || 0, helper: "Finance-owned invoice follow-up view", target: "placement-finance" }
  ];
  const actions = [
    { title: "Manage assigned clients", copy: "Update account details, monitor DM activation, and request clarification.", target: "client-accounts" },
    { title: "Create client requisitions", copy: "Capture scope, priority, SLA, skills, and commercial context for DM review.", target: "client-requirements" },
    { title: "Assign recruiters", copy: "Allocate recruiters once the DM has approved the requirement for recruitment.", target: "service-assignments" },
    { title: "Forward shortlists", copy: "Review recruiter submissions and send client-ready packets through the portal.", target: "client-submissions" },
    { title: "Coordinate interviews", copy: "Track interviews, feedback, offer movement, joining, and replacement risk.", target: "interviews" },
    { title: "Notify Finance", copy: "Send verified joining and commercial evidence to Finance without issuing invoices.", target: "placement-finance" }
  ];

  return (
    <section className="role-workspace-panel panel">
      <div className="role-workspace-head">
        <div>
          <span>Sales workspace</span>
          <h2>Sales Command Center</h2>
          <p>Account-owner view for assigned clients, client requisitions, recruiter allocation, shortlist forwarding, interview coordination, joining follow-up, and Finance notification.</p>
        </div>
        <StatusPill value="Sales scoped" />
      </div>
      <div className="role-focus-grid">
        {tiles.map((tile) => (
          <button className="planner-command-card" key={tile.label} onClick={() => onNavigate?.(tile.target)} type="button">
            <span>{tile.label}</span>
            <strong>{tile.value}</strong>
            <small>{tile.helper}</small>
          </button>
        ))}
      </div>
      <div className="role-task-grid">
        {actions.map((action) => (
          <ActionCardLink
            key={action.title}
            action={{ ...action, route: routeForActionTarget(action.target), description: action.copy }}
            className="role-task-card"
            onNavigate={onNavigate}
          />
        ))}
      </div>
      <AiAgentLaunchpad bootstrap={bootstrap} onNavigate={onNavigate} compact />
    </section>
  );
}

function RecruiterCommandCenter({ bootstrap, onNavigate }) {
  const actor = bootstrap?.auth?.actor || {};
  const actorName = actor.full_name || "";
  const requisitions = bootstrap?.requisitions || [];
  const plannerSummary = bootstrap?.plannerSummary || {};
  const reports = bootstrap?.reports || {};
  const aiInsights = bootstrap?.aiInsights || {};
  const ownRequisitions = requisitions.filter((req) => {
    const recruiter = String(req.recruiter || req.primary_recruiter_name || "").toLowerCase();
    return actorName && recruiter.includes(actorName.toLowerCase());
  });
  const openOwn = ownRequisitions.filter((req) => ["Open", "Recruiter Assigned", "Recruitment Started", "Approved for Recruitment"].includes(req.status));
  const slaRisk = (ownRequisitions.length ? ownRequisitions : requisitions).filter((req) => req.sla_health === "At Risk").length;
  const stageRows = reports.byStage || [];
  const submitted = stageRows.find((row) => row.stage === "Screening")?.count || 0;
  const interviewed = stageRows.find((row) => row.stage === "Interview")?.count || 0;
  const offered = stageRows.find((row) => row.stage === "Offer")?.count || 0;
  const hired = stageRows.find((row) => row.stage === "Hired")?.count || 0;
  const tiles = [
    { label: "My assignments", value: openOwn.length || "Open", helper: "Assigned requisitions only", target: "service-assignments" },
    { label: "Sourcing queue", value: submitted, helper: "Screening and profile review", target: "candidates" },
    { label: "Interviews", value: plannerSummary.interviews_awaiting_scheduling || interviewed, helper: "Scheduling and feedback", target: "interviews" },
    { label: "Offers", value: offered, helper: "Offer acceptance and negotiation", target: "offers" },
    { label: "Joinings", value: hired, helper: "Pre-boarding and confirmation", target: "preboarding" },
    { label: "SLA risk", value: slaRisk, helper: "Jobs needing recruiter attention", target: "pipeline" }
  ];
  const actions = [
    { title: "Open assigned work", copy: "Accept assignment, mark recruitment started, raise queries, and prepare delivery.", target: "service-assignments" },
    { title: "Search and screen CVs", copy: "Use AI fit, resume parsing, skill validation, salary, notice, and availability checks.", target: "candidates" },
    { title: "Move candidates", copy: "Update suitable, rejected, hold, future pipeline, interview, selected, offer, and joined status.", target: "pipeline" },
    { title: "Prepare Sales packet", copy: "Submit reviewed profiles to Sales with recruiter assessment and screening notes.", target: "client-submissions" },
    { title: "Coordinate interviews", copy: "Schedule rounds, send instructions, collect feedback, and move next-round outcomes.", target: "interviews" },
    { title: "AI delivery assistant", copy: "Review match ranking, questions, engagement drafts, dropout risk, and next-best actions.", target: "ai-insights" }
  ];
  const recommendations = [
    aiInsights?.screening_queue?.pending_interview_feedback
      ? `${aiInsights.screening_queue.pending_interview_feedback} interview feedback item${Number(aiInsights.screening_queue.pending_interview_feedback) === 1 ? "" : "s"} need follow-up.`
      : "No delayed interview feedback is currently flagged.",
    plannerSummary.overdue_tasks ? `${plannerSummary.overdue_tasks} overdue delivery task${Number(plannerSummary.overdue_tasks) === 1 ? "" : "s"} need recruiter movement.` : "No overdue delivery tasks are visible.",
    "Profiles should move to Sales review only after CV review, availability, compensation fit, consent, and notice period checks are complete."
  ];

  return (
    <section className="role-workspace-panel recruiter-command-panel panel">
      <div className="role-workspace-head">
        <div>
          <span>Recruiter workspace</span>
          <h2>Recruiter Command Center</h2>
          <p>Candidate delivery cockpit for assigned requisitions: sourcing, screening, shortlist preparation, interviews, offers, pre-boarding, joining, and post-joining follow-up.</p>
        </div>
        <StatusPill value="Assigned work only" />
      </div>
      <div className="role-focus-grid">
        {tiles.map((tile) => (
          <button className="planner-command-card" key={tile.label} onClick={() => onNavigate?.(tile.target)} type="button">
            <span>{tile.label}</span>
            <strong>{tile.value}</strong>
            <small>{tile.helper}</small>
          </button>
        ))}
      </div>
      <div className="role-task-grid">
        {actions.map((action) => (
          <ActionCardLink
            key={action.title}
            action={{ ...action, route: routeForActionTarget(action.target), description: action.copy }}
            className="role-task-card"
            onNavigate={onNavigate}
          />
        ))}
      </div>
      <div className="recruiter-command-note">
        <div>
          <span>AI delivery guidance</span>
          <h3>Next best actions</h3>
        </div>
        <ul>
          {recommendations.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </div>
      <AiAgentLaunchpad bootstrap={bootstrap} onNavigate={onNavigate} compact />
    </section>
  );
}

function buildDmApprovalModules(bootstrap = {}) {
  const plannerSummary = bootstrap.plannerSummary || {};
  const pendingRequisitions = bootstrap.pendingApprovalRequisitions || {};
  const pendingReqItems = pendingRequisitions.items || [];
  const serviceSummary = bootstrap.serviceSummary || bootstrap.recruitmentServices?.summary || {};
  const aiInsights = bootstrap.aiInsights || {};
  const requisitions = bootstrap.requisitions || [];
  const pendingServiceClients = bootstrap.pendingServiceClients || [];
  const pendingServiceRequirements = bootstrap.pendingServiceRequirements || [];
  const salesOwnerFor = (record = {}) => (
    record.account_owner_name
    || record.account_owner
    || record.sales_owner_name
    || record.account_owner_email
    || record.sales_owner_email
    || ""
  );
  const unassignedServiceRequirements = pendingServiceRequirements.filter((requirement) => !salesOwnerFor(requirement));
  const reports = bootstrap.reports || {};
  const recruiterQueue = Number(plannerSummary.interviews_awaiting_scheduling || aiInsights.screening_queue?.pending_interview_feedback || 0);
  const clientRegistrationRows = pendingServiceClients.map((client) => ({
    title: `${client.client_code || "New client"} - ${client.name}`,
    meta: `${client.status || "Pending Approval"} - ${client.primary_contact_email || client.region || "Client registration"}`,
    status: client.status || "Pending Approval",
    target: "dm-approvals",
    entityType: "service_client",
    id: client.id,
    clientName: client.name,
    details: [
      ["Company", client.name],
      ["Client code", client.client_code],
      ["Client type", client.client_type],
      ["Industry", client.industry],
      ["Region", client.region],
      ["Contact name", client.primary_contact_name],
      ["Contact email", client.primary_contact_email],
      ["Contact phone", client.primary_contact_phone],
      ["Submitted", formatDate(client.created_at)],
      ["Last updated", formatDate(client.updated_at)]
    ]
  }));
  const clientRequirementRows = requisitions
    .filter((req) => (
      (String(req.req_code || "").startsWith("CLIENT-REQ") || String(req.jd_summary || "").toLowerCase().includes("client"))
      && (req.status === "Pending Approval" || Number(req.pending_approvals || 0) > 0)
      && !req.is_client_origin
      && !pendingServiceRequirements.some((requirement) => requirement.requisition_code === req.req_code)
    ))
    .slice(0, 8)
    .map((req) => ({
      title: `${req.req_code} - ${req.title}`,
      meta: `${req.status || "Pending"} - ${req.department_name || req.department || "Client requirement"}`,
      status: req.status || "Pending",
      target: `/app/requisitions/${req.id}`,
      entityType: "requisition",
      id: req.id,
      requirementCode: req.req_code,
      requirementTitle: req.title
    }));
  const serviceRequirementRows = pendingServiceRequirements.map((requirement) => ({
    title: `${requirement.requirement_code || "Client requirement"} - ${requirement.title}`,
    meta: `${requirement.status || "Pending"} - ${requirement.service_client_name || "Client"}${requirement.requisition_code ? ` - ${requirement.requisition_code}` : ""}`,
    status: requirement.status || "Pending",
    target: `/app/client-requirements/${requirement.id}`,
    entityType: "service_requirement",
    id: requirement.id,
    requirementCode: requirement.requirement_code,
    requirementTitle: requirement.title
  }));
  const recruiterRows = [
    ...(reports.byStage || [])
      .filter((stage) => Number(stage.count || 0) > 0)
      .slice(0, 4)
      .map((stage) => ({
        title: `${stage.stage} queue`,
        meta: `${stage.count} candidate${Number(stage.count || 0) === 1 ? "" : "s"} need recruiter movement or DM review`,
        status: Number(stage.count || 0) > 8 ? "Review required" : "Pending",
        target: `/app/pipeline?stage=${encodeURIComponent(stage.stage)}`,
        queueType: "pipeline_stage",
        stage: stage.stage
      })),
    ...(aiInsights.screening_queue?.items || []).slice(0, 4).map((item) => ({
      title: item.candidate_name || item.title || "Screening item",
      meta: item.reason || item.requisition || "Recruiter screening queue",
      status: item.status || "Pending",
      target: "ai-insights"
    }))
  ].slice(0, 8);

  return [
    {
      key: "client-registration",
      icon: Building2,
      source: "Client",
      title: "Client registration approvals",
      count: Number(pendingServiceClients.length),
      status: Number(pendingServiceClients.length) ? "Pending" : "Waiting",
      copy: "New companies from the client portal wait here until DM approves portal access. They do not enter Client Accounts before approval.",
      target: "dm-approvals",
      actions: [],
      rows: clientRegistrationRows
    },
    {
      key: "client",
      icon: BriefcaseBusiness,
      source: "Client requisitions",
      title: "Client requisition approval requests",
      count: Number(pendingServiceRequirements.length + clientRequirementRows.length),
      status: Number(pendingServiceRequirements.length + clientRequirementRows.length) ? "Pending" : "Waiting",
      copy: "Only requisitions and hiring demands created by clients appear here for DM review and routing.",
      target: "client-requirements",
      actions: [
        { label: "Client Requirements", target: "client-requirements" }
      ],
      rows: [...serviceRequirementRows, ...clientRequirementRows]
    },
    {
      key: "sales",
      icon: WalletCards,
      source: "Sales",
      title: "Sales approval requests",
      count: pendingReqItems.length,
      status: pendingReqItems.length ? "Review required" : "Healthy",
      copy: "Sales and commercial approval items appear here when pricing, budget, contract readiness, or approval routing needs DM decision.",
      target: "requisitions",
      actions: [
        { label: "Requisition Approvals", target: "requisitions" },
        { label: "Placement Finance", target: "placement-finance" }
      ],
      rows: pendingReqItems.slice(0, 8).map((req) => ({
        title: `${req.req_code} - ${req.title}`,
        meta: `${req.pending_approvals || 0} pending step${Number(req.pending_approvals || 0) === 1 ? "" : "s"} - ${req.hiring_manager || req.hiring_manager_name || "Owner pending"}`,
        status: req.status || "Pending Approval",
        target: `/app/requisitions/${req.id}`
      }))
    },
    {
      key: "recruiter",
      icon: Users,
      source: "Recruiters",
      title: "Recruiter approval requests",
      count: Number(serviceSummary.client_submissions || recruiterQueue || 0),
      status: Number(serviceSummary.client_submissions || recruiterQueue || 0) ? "Pending" : "Waiting",
      copy: "Recruiter assignment, shortlist quality review, interview scheduling, and profile movement requests come here before client delivery.",
      target: "client-submissions",
      actions: [
        { label: "Shortlists", target: "client-submissions" }
      ],
      rows: recruiterRows
    }
  ];
}

function DmRequirementPacket({ id, children }) {
  const [packet, setPacket] = useState(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getRecordDetail("service_requirement", id).then(({ record }) => {
      if (!record.client_requirement) throw new Error("Requirement details are unavailable for this account.");
      if (current) setPacket(record.client_requirement);
    }).catch((failure) => {
      if (current) setError(failure.message);
    });
    return () => { current = false; };
  }, [id, attempt]);

  if (error) {
    return (
      <div className="requirement-packet">
        <p role="alert">{error}</p>
        <button className="small-action" type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>Retry loading details</button>
      </div>
    );
  }
  if (!packet) return <p className="requirement-packet" role="status">Loading client requirement details…</p>;
  return <RequirementPacket packet={packet}>{children}</RequirementPacket>;
}

function DmApprovalModulesPanel({ bootstrap, pipelineData, onNavigate, onRefresh, onClientRegistrationAction, onClientRequirementAction, onRequisitionApprovalAction, onRecruiterApprovalAction }) {
  const DECISION_VISIBILITY_MS = 5 * 60 * 1000;
  const [decisionHistory, setDecisionHistory] = useState([]);
  const [requirementDecisionError, setRequirementDecisionError] = useState("");
  const [approvalClock, setApprovalClock] = useState(() => Date.now());
  const locallyDecidedIds = useMemo(() => new Set(decisionHistory.map((item) => `${item.entityType}:${item.id}`)), [decisionHistory]);
  const allPipelineCards = useMemo(() => (pipelineData?.columns || []).flatMap((column) => (
    (column.cards || []).map((card) => ({ ...card, pipelineStage: column.stage }))
  )), [pipelineData]);
  const isRecruiterDecisionComplete = (card) => ["DM Approved", "Rejected"].includes(String(card?.status || ""));
  const recentServerDecisions = allPipelineCards.filter((card) => {
    if (!isRecruiterDecisionComplete(card)) return false;
    const decidedAt = Date.parse(card.updated_at || "");
    return Number.isFinite(decidedAt) && approvalClock - decidedAt < DECISION_VISIBILITY_MS;
  });
  const pendingRecruiterCards = allPipelineCards.filter((card) => (
    !isRecruiterDecisionComplete(card) && !locallyDecidedIds.has(`application:${card.id}`)
  ));
  const recentLocalRecruiterDecisions = decisionHistory
    .filter((item) => item.entityType === "application" && approvalClock - item.decidedAt < DECISION_VISIBILITY_MS)
    .map((item) => ({
      ...item.card,
      status: item.decision === "approve" ? "DM Approved" : "Rejected",
      updated_at: new Date(item.decidedAt).toISOString(),
      pipelineStage: item.card.pipelineStage || item.card.stage
    }));
  const visibleRecruiterCards = [...pendingRecruiterCards, ...recentServerDecisions, ...recentLocalRecruiterDecisions]
    .filter((card, index, cards) => cards.findIndex((item) => item.id === card.id) === index);
  const modules = buildDmApprovalModules(bootstrap).map((module) => {
    if (module.key === "client-registration") {
      const recentRows = decisionHistory
        .filter((item) => item.entityType === "service_client" && approvalClock - item.decidedAt < DECISION_VISIBILITY_MS)
        .map((item) => ({ ...item.row, status: item.decision === "approve" ? "Approved" : "Rejected", decisionComplete: true, decisionAction: item.decision }));
      const pendingRows = module.rows.filter((row) => !locallyDecidedIds.has(`service_client:${row.id}`));
      return {
        ...module,
        count: pendingRows.length,
        status: pendingRows.length ? "Pending" : "Waiting",
        rows: [...pendingRows, ...recentRows]
      };
    }
    if (module.key === "client") {
      const recentRows = decisionHistory
        .filter((item) => ["service_requirement", "requisition"].includes(item.entityType) && approvalClock - item.decidedAt < DECISION_VISIBILITY_MS)
        .map((item) => ({ ...item.row, status: item.decision === "approve" ? "Approved for Recruitment" : "Rejected", decisionComplete: true, decisionAction: item.decision }));
      const pendingRows = module.rows.filter((row) => !locallyDecidedIds.has(`${row.entityType}:${row.id}`));
      return {
        ...module,
        count: pendingRows.length,
        status: pendingRows.length ? "Pending" : "Waiting",
        rows: [...pendingRows, ...recentRows]
      };
    }
    if (module.key !== "recruiter" || !pipelineData) return module;
    const stages = [...new Set(visibleRecruiterCards.map((card) => card.pipelineStage || card.stage).filter(Boolean))];
    return {
      ...module,
      count: pendingRecruiterCards.length,
      status: pendingRecruiterCards.length ? "Pending" : "Waiting",
      rows: stages.map((stage) => {
        const pendingCount = pendingRecruiterCards.filter((card) => (card.pipelineStage || card.stage) === stage).length;
        return {
          title: `${stage} queue`,
          meta: pendingCount
            ? `${pendingCount} candidate${pendingCount === 1 ? "" : "s"} need recruiter movement or DM review`
            : "Decision completed — retained here for five minutes",
          status: pendingCount ? "Pending" : "Completed",
          target: `/app/pipeline?stage=${encodeURIComponent(stage)}`,
          queueType: "pipeline_stage",
          stage
        };
      })
    };
  });
  const [selectedModuleKey, setSelectedModuleKey] = useState(modules[0]?.key || "client");
  const [queueVisit, setQueueVisit] = useState(0);
  const queueHeadingRef = useRef(null);
  const [busyRow, setBusyRow] = useState("");
  const [expandedQueueKey, setExpandedQueueKey] = useState("");
  const total = modules.reduce((sum, item) => sum + Number(item.count || 0), 0);
  const selectedModule = modules.find((module) => module.key === selectedModuleKey) || modules[0];
  useEffect(() => {
    if (!queueVisit) return;
    const heading = queueHeadingRef.current;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView?.({ block: "start" });
  }, [queueVisit]);

  const pipelineColumns = pipelineData?.columns || [];
  const pipelineCardsForRow = (row) => {
    if (row.queueType !== "pipeline_stage") return [];
    return visibleRecruiterCards.filter((card) => (card.pipelineStage || card.stage) === row.stage);
  };
  useEffect(() => {
    if (!decisionHistory.length && !recentServerDecisions.length) return undefined;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setApprovalClock(now);
      setDecisionHistory((current) => current.filter((item) => now - item.decidedAt < DECISION_VISIBILITY_MS));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [decisionHistory.length, recentServerDecisions.length]);
  const openQueueRow = (row, rowKey, opensInline) => {
    if (opensInline) {
      setExpandedQueueKey((current) => current === rowKey ? "" : rowKey);
      return;
    }
    onNavigate(row.target);
  };
  const runClientAction = async (row, action) => {
    if (!row?.id || !onClientRegistrationAction) return;
    const key = `${row.id}:${action}`;
    setBusyRow(key);
    try {
      if (action === "undo" && !window.confirm(`Are you sure you want to undo ${row.decisionAction === "reject" ? "rejection" : "approval"}?`)) return;
      await onClientRegistrationAction(row.id, action, row);
      if (action === "undo") {
        setDecisionHistory((current) => current.filter((item) => !(item.entityType === "service_client" && item.id === row.id)));
        return;
      }
      if (["approve", "reject"].includes(action)) {
        const decidedAt = Date.now();
        setApprovalClock(decidedAt);
        setDecisionHistory((current) => [
          ...current.filter((item) => !(item.entityType === "service_client" && item.id === row.id)),
          { entityType: "service_client", id: row.id, decision: action, decidedAt, row }
        ]);
      }
    } finally {
      setBusyRow("");
    }
  };
  const runRecruiterApprovalAction = async (card, decision) => {
    if (!card?.id || !onRecruiterApprovalAction) return;
    const key = `${card.id}:dm-${decision}`;
    setBusyRow(key);
    try {
      if (decision === "undo" && !window.confirm(`Are you sure you want to undo ${card.status === "Rejected" ? "rejection" : "approval"}?`)) return;
      await onRecruiterApprovalAction(card, decision);
      if (decision === "undo") {
        setDecisionHistory((current) => current.filter((item) => !(item.entityType === "application" && item.id === card.id)));
        return;
      }
      const decidedAt = Date.now();
      setApprovalClock(decidedAt);
      setDecisionHistory((current) => [
        ...current.filter((item) => !(item.entityType === "application" && item.id === card.id)),
        { entityType: "application", id: card.id, decision, decidedAt, card }
      ]);
    } finally {
      setBusyRow("");
    }
  };
  const runClientRequirementAction = async (row, decision) => {
    const actionHandler = row?.entityType === "requisition" ? onRequisitionApprovalAction : onClientRequirementAction;
    if (!row?.id || !actionHandler) return;
    const key = `${row.id}:requirement-${decision}`;
    setRequirementDecisionError("");
    setBusyRow(key);
    try {
      if (decision === "undo" && !window.confirm(`Are you sure you want to undo ${row.decisionAction === "reject" ? "rejection" : "approval"}?`)) return;
      await actionHandler(row, decision);
      if (decision === "undo") {
        setDecisionHistory((current) => current.filter((item) => !(item.entityType === row.entityType && item.id === row.id)));
        return;
      }
      const decidedAt = Date.now();
      setApprovalClock(decidedAt);
      setDecisionHistory((current) => [
        ...current.filter((item) => !(item.entityType === row.entityType && item.id === row.id)),
        { entityType: row.entityType, id: row.id, decision, decidedAt, row }
      ]);
    } catch (error) {
      setRequirementDecisionError(error.message);
    } finally {
      setBusyRow("");
    }
  };

  return (
    <section className="panel dm-approval-panel">
      <div className="panel-heading">
        <div>
          <span>Approval modules</span>
          <h2>Incoming DM approval requests</h2>
        </div>
        <StatusPill value={total ? "Review required" : "Healthy"} />
      </div>
      <p className="dm-approval-intro">Requests from client intake, sales/commercial workflows, and recruiters are grouped here before the DM opens the specific module to approve, return, clarify, or assign the work.</p>
      <div className="dm-approval-grid">
        {modules.map((module) => (
          <button
            aria-pressed={selectedModule?.key === module.key}
            aria-controls="dm-approval-queue"
            className={cx("dm-approval-card", selectedModule?.key === module.key && "selected")}
            data-approval-queue={module.key}
            key={module.key}
            onClick={() => {
              if (selectedModuleKey !== module.key) setExpandedQueueKey("");
              setSelectedModuleKey(module.key);
              setQueueVisit((current) => current + 1);
            }}
            type="button"
          >
            <div className="dm-approval-card-head">
              <span className="dm-approval-icon"><module.icon size={20} /></span>
              <StatusPill value={module.status} />
            </div>
            <span className="dm-approval-source">{module.source}</span>
            <h3>{module.title}</h3>
            <strong>{module.count}</strong>
            <p>{module.copy}</p>
            <span className="dm-approval-select-hint">View queue</span>
          </button>
        ))}
      </div>
      {requirementDecisionError && <p className="form-error-summary" role="alert">{requirementDecisionError}</p>}
      {selectedModule && (
        <div className="dm-approval-queue" id="dm-approval-queue" role="region" aria-labelledby="dm-approval-queue-title">
          <div className="dm-approval-queue-head">
            <div>
              <span>{selectedModule.source} queue</span>
              <h3 id="dm-approval-queue-title" ref={queueHeadingRef} tabIndex={-1}>{selectedModule.title}</h3>
            </div>
            <div className="dm-approval-actions">
              {selectedModule.key === "client" && <button className="small-action" type="button" onClick={onRefresh}>Refresh requests</button>}
              {selectedModule.actions.map((action) => (
                <button className="small-action" type="button" key={action.label} onClick={() => onNavigate(action.target)}>
                  {action.label}
                </button>
              ))}
            </div>
          </div>
          {selectedModule.rows.length ? (
            <div className="dm-approval-queue-list">
              {selectedModule.rows.map((row) => {
                const isClientRegistration = selectedModule.key === "client-registration" && row.entityType === "service_client";
                const isClientRequirement = selectedModule.key === "client" && ["service_requirement", "requisition"].includes(row.entityType);
                const isServiceRequirement = isClientRequirement && row.entityType === "service_requirement";
                const opensInline = isClientRegistration || isServiceRequirement || row.queueType === "pipeline_stage";
                const rowKey = `${selectedModule.key}-${row.entityType || "queue"}-${row.id || row.stage || row.title}`;
                const isExpanded = expandedQueueKey === rowKey;
                const rowCards = pipelineCardsForRow(row);
                const openRow = () => openQueueRow(row, rowKey, opensInline);
                const actionLabel = opensInline
                  ? isExpanded ? "Hide details" : row.queueType === "pipeline_stage" ? "View records" : "Review details"
                  : "Open details";
                return (
                <div className="dm-approval-queue-item" key={rowKey}>
                <article
                  className={cx("dm-approval-queue-row", isExpanded && "selected")}
                  onClick={(event) => {
                    if (!event.target.closest("button, a")) openRow();
                  }}
                >
                  <div>
                    <strong>{row.title}</strong>
                    <span>{row.meta}</span>
                  </div>
                  <div>
                    <StatusPill value={row.status} />
                    <button className="small-action" data-action-tone="navigate" type="button" aria-expanded={opensInline ? isExpanded : undefined} onClick={openRow}>
                      {actionLabel}
                    </button>
                    {isClientRegistration ? (
                      <span className="dm-approval-inline-actions" onClick={(event) => event.stopPropagation()}>
                        <small>{row.decisionComplete ? "Decision recorded — clears automatically in five minutes" : "Registration approval"}</small>
                        <button
                          className={cx("small-action", row.status === "Approved" && "rs-approved-action undo-decision-action")}
                          data-action-tone={row.status === "Approved" ? "return" : "approve"}
                          disabled={(row.decisionComplete && row.decisionAction !== "approve") || busyRow === `${row.id}:${row.decisionComplete ? "undo" : "approve"}`}
                          onClick={() => runClientAction(row, row.decisionComplete ? "undo" : "approve")}
                          type="button"
                        >
                          {row.status === "Approved" ? "Undo approval" : "Approve"}
                        </button>
                        <button data-action-tone="return"
                          className="small-action"
                          disabled={row.decisionComplete || busyRow === `${row.id}:ask-clarification`}
                          onClick={() => runClientAction(row, "ask-clarification")}
                          type="button"
                        >
                          Clarify
                        </button>
                        <button
                          className="small-action danger"
                          data-action-tone={row.status === "Rejected" ? "return" : "reject"}
                          disabled={(row.decisionComplete && row.decisionAction !== "reject") || busyRow === `${row.id}:${row.decisionComplete ? "undo" : "reject"}`}
                          onClick={() => runClientAction(row, row.decisionComplete ? "undo" : "reject")}
                          type="button"
                        >
                          {row.status === "Rejected" ? "Undo rejection" : "Reject"}
                        </button>
                      </span>
                    ) : isClientRequirement && !isServiceRequirement ? (
                      <span className="dm-approval-inline-actions" onClick={(event) => event.stopPropagation()}>
                        <small>{row.decisionComplete ? "Decision recorded — clears automatically in five minutes" : "DM requisition decision"}</small>
                        {row.decisionComplete ? (
                          <button
                            aria-label={row.decisionAction === "reject" ? "Undo rejection" : "Undo approval"}
                            className={cx(
                              "small-action undo-decision-action",
                              row.decisionAction === "approve" ? "rs-approved-action" : "danger"
                            )}
                            data-action-tone="return"
                            disabled={busyRow === `${row.id}:requirement-undo`}
                            onClick={() => runClientRequirementAction(row, "undo")}
                            type="button"
                          >
                            <span>{row.decisionAction === "reject" ? "Undo rejection" : "Undo approval"}</span>
                          </button>
                        ) : (
                          <>
                            <button data-action-tone="approve"
                              className="small-action"
                              disabled={busyRow === `${row.id}:requirement-approve`}
                              onClick={() => runClientRequirementAction(row, "approve")}
                              type="button"
                            >
                              Approve
                            </button>
                            <button data-action-tone="reject"
                              className="small-action danger"
                              disabled={busyRow === `${row.id}:requirement-reject`}
                              onClick={() => runClientRequirementAction(row, "reject")}
                              type="button"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </span>
                    ) : null}
                  </div>
                </article>
                {isServiceRequirement && isExpanded && (
                  <DmRequirementPacket id={row.id}>
                    {row.decisionComplete ? (
                      <button className="small-action" data-action-tone="return" type="button" disabled={Boolean(busyRow)} onClick={() => runClientRequirementAction(row, "undo")}>
                        {row.decisionAction === "reject" ? "Undo rejection" : "Undo approval"}
                      </button>
                    ) : (
                      <>
                        <button data-action-tone="approve" className="small-action" type="button" disabled={Boolean(busyRow)} onClick={() => runClientRequirementAction(row, "approve")}>Approve</button>
                        <button data-action-tone="reject" className="small-action danger" type="button" disabled={Boolean(busyRow)} onClick={() => runClientRequirementAction(row, "reject")}>Reject</button>
                      </>
                    )}
                    <button className="small-action" data-action-tone="navigate" type="button" onClick={() => onNavigate(row.target)}>Open in Client Requirements</button>
                  </DmRequirementPacket>
                )}
                {isClientRegistration && isExpanded && (
                  <div className="dm-registration-detail" onClick={(event) => event.stopPropagation()}>
                    <div>
                      <span>Registered client packet</span>
                      <h4>{row.clientName || row.title}</h4>
                      <p>This company is waiting in DM Approvals only. It becomes a Client Account after DM approval.</p>
                    </div>
                    <div className="dm-registration-detail-grid">
                      {(row.details || []).map(([label, value]) => (
                        <span key={label}>
                          <strong>{label}</strong>
                          {value || "Not provided"}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {row.queueType === "pipeline_stage" && isExpanded && (
                  <div className="dm-approval-stage-records">
                    <div className="dm-approval-stage-records-head">
                      <span>{row.stage} records</span>
                      <button
                        className="small-action"
                        type="button"
                        onClick={() => onNavigate(row.target)}
                      >
                        Open filtered pipeline
                      </button>
                    </div>
                    {rowCards.length ? (
                      <div className="dm-approval-stage-record-list">
                        {rowCards.map((card) => (
                          <article
                            className="dm-approval-stage-record"
                            key={card.id}
                            onClick={(event) => {
                              if (!event.target.closest("button, a")) onNavigate(`/app/pipeline/applications/${card.id}`);
                            }}
                          >
                            <div>
                              <strong>{card.candidate?.full_name || "Candidate"}</strong>
                              <span>{card.requisition?.req_code || "REQ"} - {card.requisition?.title || "Requisition"}</span>
                              <small>{card.screening_status || card.status || row.stage} - {Number.isFinite(Number(card.score)) ? `${card.score}% match` : "No AI score"} - updated {formatDate(card.updated_at)}</small>
                            </div>
                            <div className="dm-approval-inline-actions">
                              <button
                                className={cx("small-action", card.status === "DM Approved" && "rs-approved-action undo-decision-action")}
                                data-action-tone={card.status === "DM Approved" ? "return" : "approve"}
                                disabled={card.status === "Rejected" || busyRow === `${card.id}:dm-${card.status === "DM Approved" ? "undo" : "approve"}`}
                                type="button"
                                onClick={() => runRecruiterApprovalAction(card, card.status === "DM Approved" ? "undo" : "approve")}
                              >
                                {card.status === "DM Approved" ? "Undo approval" : "Approve"}
                              </button>
                              <button
                                className="small-action danger"
                                data-action-tone={card.status === "Rejected" ? "return" : "reject"}
                                disabled={card.status === "DM Approved" || busyRow === `${card.id}:dm-${card.status === "Rejected" ? "undo" : "reject"}`}
                                type="button"
                                onClick={() => runRecruiterApprovalAction(card, card.status === "Rejected" ? "undo" : "reject")}
                              >
                                {card.status === "Rejected" ? "Undo rejection" : "Reject"}
                              </button>
                              <button className="small-action" data-action-tone="navigate" type="button" onClick={() => onNavigate(`/app/pipeline/applications/${card.id}`)}>
                                Open application
                              </button>
                              <button className="small-action" type="button" onClick={() => onNavigate(`/app/candidates/${card.candidate?.id}`)}>
                                Candidate
                              </button>
                            </div>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <p className="dm-approval-stage-empty">
                        {pipelineData ? "No records from this stage are visible in the current role scope." : "Loading this queue's application records..."}
                      </p>
                    )}
                  </div>
                )}
                </div>
                );
              })}
            </div>
          ) : (
            <div className="dm-approval-empty">
              <CheckCircle2 size={22} />
              <p>No records are currently waiting in this queue.</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function App() {
  const mainShellRef = useRef(null);
  const mainContentScrollRef = useRef(null);
  const [routeState, setRouteState] = useState(() => parseAppRoute());
  const [active, setActive] = useState(() => parseAppRoute().module);
  const [role, setRole] = useState("Admin");
  const [locale, setLocale] = useState("en");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [bootstrap, setBootstrap] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogMode, setDialogMode] = useState("create");
  const [dialogSeed, setDialogSeed] = useState(null);
  const [error, setError] = useState("");
  const [auth, setAuth] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [setupStatus, setSetupStatus] = useState(null);
  const [moduleData, setModuleData] = useState({});
  const [moduleLoading, setModuleLoading] = useState(false);
  const [routeRecord, setRouteRecord] = useState(null);
  const [routeRecordLoading, setRouteRecordLoading] = useState(false);
  const [busyAgencyId, setBusyAgencyId] = useState(null);
  const [assigningAgencyId, setAssigningAgencyId] = useState(null);
  const [agencyFollowUpResult, setAgencyFollowUpResult] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const closeNavigation = useCallback(() => {
    setNavOpen(false);
    const toggle = document.querySelector(".mobile-nav-toggle");
    if (toggle?.getClientRects().length) toggle.focus();
  }, []);

  useEffect(() => {
    if (!navOpen) return undefined;
    const narrow = window.matchMedia("(max-width: 1180px)");
    const frame = window.requestAnimationFrame(() => {
      if (narrow.matches) document.querySelector(".sidebar-close")?.focus();
    });
    function closeOnEscape(event) {
      if (narrow.matches && event.key === "Escape") closeNavigation();
    }
    function closeOnDesktop(event) {
      if (!event.matches) setNavOpen(false);
    }
    document.addEventListener("keydown", closeOnEscape);
    narrow.addEventListener("change", closeOnDesktop);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", closeOnEscape);
      narrow.removeEventListener("change", closeOnDesktop);
    };
  }, [navOpen, closeNavigation]);
  const [pendingTransition, setPendingTransition] = useState(null);
  const [notice, setNotice] = useState("");
  const [identitySwitching, setIdentitySwitching] = useState(false);
  const [dashboardPreferences, setDashboardPreferences] = useState(dashboardWidgetDefaults);
  const [savedViews, setSavedViews] = useState([]);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const publicPath = window.location.pathname.replace(/\/+$/, "") || "/";
  const isPublicRuntime = window.__RMM_RUNTIME_ROLE__ === "public";
  const isPublicClientPortal = isPortalPath(publicPath);
  const isCandidateAiInterview = publicPath.startsWith("/candidate/ai-interview/");
  const isCandidateAiScreening = publicPath.startsWith("/candidate/ai-screening/");
  const preferenceScope = `${auth?.actor?.id || "anonymous"}:${role}`;

  useEffect(() => {
    if (!auth?.authenticated) return;
    try {
      setDashboardPreferences({ ...dashboardWidgetDefaults, ...JSON.parse(localStorage.getItem(`rmm:dashboard:${preferenceScope}`) || "{}") });
      setSavedViews(JSON.parse(localStorage.getItem(`rmm:views:${preferenceScope}`) || "[]"));
      if (!localStorage.getItem(`rmm:onboarding:${preferenceScope}`)) setOnboardingOpen(true);
    } catch {
      setDashboardPreferences(dashboardWidgetDefaults);
      setSavedViews([]);
    }
  }, [auth?.authenticated, preferenceScope]);

  function updateDashboardPreferences(next) {
    setDashboardPreferences(next);
    localStorage.setItem(`rmm:dashboard:${preferenceScope}`, JSON.stringify(next));
  }

  function saveCurrentView(name) {
    const next = [{ id: `${Date.now()}`, name, module: active, search, filter }, ...savedViews].slice(0, 10);
    setSavedViews(next);
    localStorage.setItem(`rmm:views:${preferenceScope}`, JSON.stringify(next));
    setNotice(`Saved view “${name}”.`);
  }

  function applySavedView(view) {
    setSearch(view.search || "");
    setFilter(view.filter || "All");
    navigateForRole(view.module || "command");
  }

  function deleteSavedView(id) {
    const next = savedViews.filter((view) => view.id !== id);
    setSavedViews(next);
    localStorage.setItem(`rmm:views:${preferenceScope}`, JSON.stringify(next));
  }

  function closeOnboarding() {
    localStorage.setItem(`rmm:onboarding:${preferenceScope}`, "complete");
    setOnboardingOpen(false);
  }

  const relayWheelToMainScroll = useCallback((event) => {
    const scroller = mainContentScrollRef.current;
    if (!scroller || Math.abs(event.deltaY) < 1 || shouldLetNestedScroll(event.target, event.deltaY, scroller)) return;
    if (scrollMainContent(scroller, event.deltaY)) event.preventDefault();
  }, []);

  useEffect(() => {
    const shell = mainShellRef.current;
    if (!shell) return undefined;
    shell.addEventListener("wheel", relayWheelToMainScroll, { capture: true, passive: false });
    return () => shell.removeEventListener("wheel", relayWheelToMainScroll, { capture: true });
  }, [relayWheelToMainScroll]);

  const relayKeyboardToMainScroll = useCallback((event) => {
    const scroller = mainContentScrollRef.current;
    if (!scroller || event.defaultPrevented) return;
    const target = event.target;
    if (target instanceof Element && target.closest(SCROLL_RELAY_FORM_SELECTOR)) return;

    const pageStep = Math.max(320, scroller.clientHeight * 0.82);
    const keyScrollMap = {
      PageDown: pageStep,
      PageUp: -pageStep,
      ArrowDown: 72,
      ArrowUp: -72,
      Home: -scroller.scrollTop,
      End: scroller.scrollHeight
    };
    const amount = event.key === " " ? (event.shiftKey ? -pageStep : pageStep) : keyScrollMap[event.key];
    if (!amount) return;
    if (scrollMainContent(scroller, amount, "smooth")) event.preventDefault();
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 2000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!navOpen) return undefined;
    function closeDrawer(event) {
      if (event.key === "Escape") setNavOpen(false);
    }
    window.addEventListener("keydown", closeDrawer);
    return () => window.removeEventListener("keydown", closeDrawer);
  }, [navOpen]);

  async function loadBootstrap() {
    if (!auth?.authenticated) return;
    const bootstrapCacheKey = scopedApiCacheKey(bootstrapCacheBaseKey, auth);
    const cached = readSessionCache(bootstrapCacheKey);
    if (cached) {
      setBootstrap(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError("");
    try {
      const data = await api(`/api/bootstrap`);
      writeSessionCache(bootstrapCacheKey, data);
      setBootstrap(data);
      setAuth(data.auth);
      setSelectedId((current) => {
        const requisitions = data.requisitions || [];
        if (current && requisitions.some((req) => Number(req.id) === Number(current))) return current;
        const workable = requisitions.find((req) => ["Open", "Approved", "Approved for Recruitment"].includes(req.status));
        return workable?.id || requisitions[0]?.id || null;
      });
    } catch (err) {
      if (err.message?.startsWith("Authentication required")) {
        clearApiSessionCache();
        setBootstrap(null);
        setAuth({ authenticated: false });
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id = selectedId, { background = false } = {}) {
    if (!id || !auth?.authenticated) return;
    if (!background) setDetailLoading(true);
    try {
      setDetail(await api(`/api/requisitions/${id}`));
    } catch (err) {
      setError(err.message);
    } finally {
      if (!background) setDetailLoading(false);
    }
  }

  async function loadModuleData(key = active, options = {}) {
    const endpoint = moduleEndpointMap[key];
    if (!auth?.authenticated || !endpoint) return;
    const force = Boolean(options.force);
    const cacheKey = scopedApiCacheKey(endpoint, auth);
    const cached = readSessionCache(cacheKey);
    if (cached && !force) {
      setModuleData((current) => ({ ...current, [key]: cached }));
      setModuleLoading(false);
    } else {
      setModuleLoading(true);
    }
    try {
      const data = await api(`${endpoint}`);
      writeSessionCache(cacheKey, data);
      setModuleData((current) => ({ ...current, [key]: data }));
      return data;
    } catch (err) {
      setError(err.message);
    } finally {
      setModuleLoading(false);
    }
  }

  useEffect(() => {
    if (isPublicRuntime) {
      setAuthChecked(true);
      return undefined;
    }
    if (isPublicClientPortal || isCandidateAiInterview) return undefined;
    async function checkAuth() {
      try {
        const [setup, next] = await Promise.all([
          api("/api/setup/status"),
          api("/api/auth/me")
        ]);
        setSetupStatus(setup);
        setAuth(next);
        if (next.authenticated) setRole(displayRoleLabel(next.role || "Recruiter"));
      } catch {
        setAuth({ authenticated: false });
      } finally {
        setAuthChecked(true);
      }
    }
    checkAuth();
  }, [isPublicRuntime, isPublicClientPortal, isCandidateAiInterview]);

  useEffect(() => {
    const syncRoute = () => {
      const parsed = parseAppRoute();
      setRouteState(parsed);
      setActive(parsed.module);
      if (parsed.module === "requisitions") {
        const nextFilter = new URLSearchParams(window.location.search).get("filter");
        if (nextFilter) setFilter(nextFilter);
      }
      if (parsed.module === "requisitions" && parsed.detailId) setSelectedId(parsed.detailId);
    };
    window.addEventListener("popstate", syncRoute);
    window.addEventListener("hashchange", syncRoute);
    syncRoute();
    return () => {
      window.removeEventListener("popstate", syncRoute);
      window.removeEventListener("hashchange", syncRoute);
    };
  }, []);

  useEffect(() => {
    if (auth?.authenticated) loadBootstrap();
  }, [auth?.authenticated, role]);

  useEffect(() => {
    if (!auth?.authenticated) return undefined;
    let stopped = false;
    const heartbeat = async () => {
      try {
        const current = await api("/api/auth/me");
        if (!stopped && !current.authenticated) {
          clearApiSessionCache();
          setAuth({ authenticated: false });
        }
      } catch {
        // A temporary network interruption should not erase an otherwise valid server session.
      }
    };
    const timer = window.setInterval(heartbeat, 15_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [auth?.authenticated]);

  useEffect(() => {
    if (active === "requisitions") loadDetail(selectedId);
  }, [active, selectedId, role, auth?.authenticated]);

  useEffect(() => {
    loadModuleData(active, { force: active === "interviews" });
    if (active === "dm-approvals") loadModuleData("pipeline");
  }, [active, role, auth?.authenticated]);

  useEffect(() => {
    async function loadRouteRecord() {
      if (!auth?.authenticated || !routeState.detailType || !routeState.detailId) {
        setRouteRecord(null);
        return;
      }
      if (["requisition", "interview", "job_posting", "audit"].includes(routeState.detailType)
        || routeState.detailType === "service_assignment") return;
      setRouteRecordLoading(true);
      try {
        setRouteRecord(await getRecordDetail(routeState.detailType, routeState.detailId));
      } catch (err) {
        setRouteRecord({ error: err.message, type: routeState.detailType });
      } finally {
        setRouteRecordLoading(false);
      }
    }
    loadRouteRecord();
  }, [routeState.detailType, routeState.detailId, auth?.authenticated, role]);

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    } finally {
      window.sessionStorage.removeItem(staffHandoffKey);
      clearApiSessionCache();
      setAuth({ authenticated: false });
      setBootstrap(null);
      setDetail(null);
      setSelectedId(null);
      window.location.replace(portalPaths["employee-login"]);
    }
  }

  useEffect(() => {
    if (!auth?.authenticated) return undefined;
    let refreshTimer = null;
    const synchronizeWorkflowViews = (event) => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(async () => {
        const mutationPath = String(event?.detail?.path || "");
        if (!mutationPath.startsWith("/api/recruitment-services/")) {
          await loadBootstrap();
        }
        await loadModuleData(active, { force: true });
      }, 120);
    };
    const reconcileExternalWorkflowChanges = () => {
      if (document.visibilityState === "visible") synchronizeWorkflowViews();
    };
    const reconciliationInterval = window.setInterval(reconcileExternalWorkflowChanges, 60000);
    window.addEventListener("rmm:workflow-mutated", synchronizeWorkflowViews);
    window.addEventListener("focus", reconcileExternalWorkflowChanges);
    return () => {
      window.removeEventListener("rmm:workflow-mutated", synchronizeWorkflowViews);
      window.removeEventListener("focus", reconcileExternalWorkflowChanges);
      window.clearInterval(reconciliationInterval);
      window.clearTimeout(refreshTimer);
    };
  }, [active, auth?.authenticated, role]);

  function chooseLocale(nextLocale) {
    setLocale(nextLocale);
    setLocaleMenuOpen(false);
  }

  async function togglePreboardingTask(task) {
    const updated = await api(`/api/preboarding/${task.id}/toggle`, { method: "POST" });
    setDetail(updated);
    await loadBootstrap();
    await loadModuleData("preboarding");
  }

  async function publishJobPosting(posting) {
    setError("");
    const data = await api(`/api/job-postings/${posting.id}/publish`, {
      method: "POST",
      body: JSON.stringify({})
    });
    setModuleData((current) => ({ ...current, "job-postings": data }));
    await loadBootstrap();
  }

  async function jobPostingAction(posting, action) {
    setError("");
    const data = await api(action === "remove" ? `/api/job-postings/${posting.id}` : `/api/job-postings/${posting.id}/${action}`, {
      method: action === "remove" ? "DELETE" : "POST",
      body: JSON.stringify({})
    });
    setModuleData((current) => ({ ...current, "job-postings": data }));
    if (action === "sync") setNotice(data.last_action?.summary || `Provider sync requested for ${posting.requisition_title}.`);
    if (action === "withdraw") setNotice(`${posting.requisition_title} was withdrawn from ${posting.channel}.`);
    if (action === "remove") setNotice(`${posting.requisition_title} was removed from ${posting.channel}.`);
    await loadBootstrap();
    return data;
  }

  async function planJobPostings(plan) {
    setError("");
    const data = await api("/api/job-postings/plan", { method: "POST", body: JSON.stringify(plan) });
    setModuleData((current) => ({ ...current, "job-postings": data }));
    setNotice("Channel drafts created from the approved requisition.");
    return data;
  }

  async function saveJobPostingDraft(posting, draft) {
    setError("");
    const data = await api(`/api/job-postings/${posting.id}/draft`, { method: "PATCH", body: JSON.stringify(draft) });
    setModuleData((current) => ({ ...current, "job-postings": data }));
    setNotice(`${posting.channel} posting copy saved.`);
    return data;
  }

  function openCreateRequisitionDialog() {
    setDialogMode("create");
    setDialogSeed(null);
    setDialogOpen(true);
  }

  async function openEditRequisitionDialog(requisitionOrId) {
    const requisitionId = typeof requisitionOrId === "object" ? requisitionOrId?.id : requisitionOrId;
    if (!requisitionId) return;
    setError("");
    try {
      const requisition = typeof requisitionOrId === "object" && requisitionOrId?.required_skills
        ? requisitionOrId
        : await api(`/api/requisitions/${requisitionId}`);
      setDialogMode("edit");
      setDialogSeed(requisition);
      setDialogOpen(true);
    } catch (err) {
      setError(err.message || "Could not open requisition editor.");
    }
  }

  async function repostRequisition(requisitionOrId) {
    const requisitionId = typeof requisitionOrId === "object" ? requisitionOrId?.id : requisitionOrId;
    if (!requisitionId) return null;
    setError("");
    const updated = await api(`/api/requisitions/${requisitionId}/repost`, {
      method: "POST",
      body: JSON.stringify({})
    });
    setDetail(updated);
    setSelectedId(updated.id);
    setNotice(`${updated.req_code} was re-routed for approval.`);
    await loadBootstrap();
    await loadModuleData("requisitions");
    await loadModuleData("job-postings");
    return updated;
  }

  async function refreshCandidateRecord(candidateId) {
    const record = await getRecordDetail("candidate", candidateId);
    setRouteRecord((current) =>
      current?.type === "candidate" && Number(current.record?.id) === Number(candidateId) ? record : current
    );
  }

  async function refreshCandidateWorkspace(candidateId, queuePath) {
    const moduleKeys = ["candidates", "pipeline", "requisitions"];
    if (queuePath) moduleKeys.push(queuePath.slice("/app/".length));
    await Promise.all([
      ...(routeState.detailType === "candidate" ? [refreshCandidateRecord(candidateId)] : []),
      loadBootstrap(),
      ...moduleKeys.map((moduleKey) => loadModuleData(moduleKey, { force: true }))
    ]);
  }

  async function advancePipelineApplication(card, stage, mode = "workflow") {
    setError("");
    const transition = (card.allowed_transitions || []).find((item) => item.target_stage === stage);
    if (!transition && mode !== "manual") return;
    if (mode === "manual") {
      setPendingTransition({
        card,
        transition: {
          target_stage: stage,
          label: `Manual route to ${stage}`,
          confirmation_required: true,
          reason_required: true,
          manual_override: true
        }
      });
      return;
    }
    setPendingTransition({ card, transition });
  }

  async function confirmPipelineTransition({ reason, confirmed }) {
    if (!pendingTransition) return;
    const { card, transition } = pendingTransition;
    const isNewAiScreeningAssignment = card.stage === "Applied"
      && transition.target_stage === "Screening"
      && !transition.manual_override;
    if (isNewAiScreeningAssignment) {
      await api("/api/ai-insights/screening-tests/assign", {
        method: "POST",
        body: JSON.stringify({ application_id: Number(card.id), test_type: "technical", duration_minutes: 45 })
      });
    } else {
      await api(`/api/applications/${card.id}/${transition.manual_override ? "manual-route" : "stage"}`, {
        method: "POST",
        body: JSON.stringify({
          stage: transition.target_stage,
          status: transition.status,
          reason,
          confirmed,
          notes: `Moved from pipeline board to ${transition.target_stage}.`
        })
      });
    }
    setPendingTransition(null);
    await loadBootstrap();
    await loadModuleData("pipeline");
    await loadModuleData("candidates");
    if (transition.target_stage === "Screening") {
      await loadModuleData("ai-screening-tests", { force: true });
    }
    if (transition.target_stage === "Interview") {
      await Promise.all([
        loadModuleData("interviews", { force: true }),
        loadModuleData("planner", { force: true }),
        api("/api/ai/interviews/prioritize", {
          method: "POST",
          body: JSON.stringify({ maximum_candidates: 100 })
        }).catch(() => {
          setError("The candidate moved to Interview. The priority planner could not refresh.");
        })
      ]);
    }
    if (transition.target_stage === "Offer") await loadModuleData("offers", { force: true });
    if (transition.target_stage === "Pre-boarding") await loadModuleData("preboarding", { force: true });
    if (routeState.detailType === "candidate") await refreshCandidateRecord(routeState.detailId);
    if (routeState.detailType === "application" && Number(routeState.detailId) === Number(card.id)) {
      setRouteRecordLoading(true);
      try {
        setRouteRecord(await getRecordDetail("application", card.id));
      } finally {
        setRouteRecordLoading(false);
      }
    }
  }

  async function updateInterviewOutcome(interview, outcome) {
    setError("");
    let disposition = {};
    if (outcome === "Rejected") {
      const reason = window.prompt("Rejection reason (skills, experience, compensation, availability, work authorization, withdrawal, role cancelled, or other):", "skills")?.trim();
      if (reason === null || reason === undefined) return;
      const reasonKey = reason.toLowerCase();
      const reasonCodes = {
        skills: "skills_gap", experience: "experience_gap", compensation: "compensation_mismatch",
        availability: "availability", "work authorization": "work_authorization", withdrawal: "candidate_withdrew",
        "role cancelled": "role_cancelled"
      };
      disposition = { reason_code: reasonCodes[reasonKey] || "other", reason };
    }
    const previousInterviews = moduleData.interviews;
    setModuleData((current) => ({
      ...current,
      interviews: current.interviews
        ? { ...current.interviews, interviews: (current.interviews.interviews || []).map((row) => Number(row.id) === Number(interview.id) ? { ...row, outcome } : row) }
        : current.interviews
    }));
    try {
      const data = await api(`/api/interviews/${interview.id}/outcome`, {
        method: "POST",
        body: JSON.stringify({ outcome, score: outcome === "Passed" ? Math.max(75, Number(interview.score || 75)) : Number(interview.score || 70), ...disposition })
      });
      setModuleData((current) => ({ ...current, interviews: data }));
      if (outcome === "Rejected") await loadModuleData("candidates", { force: true });
    } catch (updateError) {
      setModuleData((current) => ({ ...current, interviews: previousInterviews }));
      throw updateError;
    }
  }

  async function agencyFollowUp(agency) {
    setError("");
    setBusyAgencyId(agency.id);
    try {
      const data = await api(`/api/agencies/${agency.id}/sla-follow-up`, {
        method: "POST",
        body: JSON.stringify({})
      });
      setAgencyFollowUpResult(data.last_action || null);
      setModuleData((current) => ({ ...current, agencies: data }));
      await loadBootstrap();
    } finally {
      setBusyAgencyId(null);
    }
  }

  async function agencyAssignRequisition(agency, payload) {
    setError("");
    setAssigningAgencyId(agency.id);
    try {
      const data = await api(`/api/agencies/${agency.id}/assign-requisition`, {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setAgencyFollowUpResult(data.last_action || null);
      setModuleData((current) => ({ ...current, agencies: data }));
      setNotice(`Assigned requisition to ${agency.name}.`);
      await loadBootstrap();
    } finally {
      setAssigningAgencyId(null);
    }
  }

  async function generateTalentPool(skill) {
    setError("");
    const data = await api(`/api/talent-pools/generate`, {
      method: "POST",
      body: JSON.stringify({ skill })
    });
    setModuleData((current) => ({ ...current, "talent-pools": data }));
    await loadBootstrap();
  }

  async function sendOfferSignature(offer, formData) {
    setError("");
    const payload = formData instanceof FormData ? formData : new FormData();
    const updated = await apiForm(`/api/offers/${offer.id}/send-signature`, payload);
    setDetail(updated);
    if (routeState.detailType === "offer_signature" && Number(routeState.detailId) === Number(offer.id)) {
      setRouteRecordLoading(true);
      try {
        setRouteRecord(await getRecordDetail("offer_signature", offer.id));
      } finally {
        setRouteRecordLoading(false);
      }
    }
    setNotice(updated.signature?.sent
      ? `Signature request sent for ${offer.candidate_name}.`
      : `Signature request prepared for ${offer.candidate_name}; provider fallback was used where configured.`);
    await loadBootstrap();
    await loadModuleData("offers");
    return updated;
  }

  function navigateForRole(target) {
    const profile = roleProfile(role);
    if (typeof target === "string" && target.startsWith("/app/")) {
      window.history.pushState({}, "", target);
      const parsed = parseAppRoute(target);
      const queryText = String(target).split("?")[1]?.split("#")[0] || "";
      const query = new URLSearchParams(queryText);
      const safeModule = profile.nav.includes(parsed.module) ? parsed.module : profile.defaultModule;
      setRouteState({ ...parsed, module: safeModule });
      setActive(safeModule);
      if (safeModule === "requisitions" && query.get("filter")) setFilter(query.get("filter"));
      if (safeModule === "requisitions" && parsed.detailId) setSelectedId(parsed.detailId);
      return;
    }
    const safeModule = profile.nav.includes(target) ? target : profile.defaultModule;
    window.history.pushState({}, "", modulePath(safeModule));
    setRouteState({ module: safeModule, detailType: null, detailId: null });
    setActive(safeModule);
  }

  async function runDmClientRegistrationAction(clientId, action, row = {}) {
    const actionLabels = {
      approve: "approved",
      reject: "rejected",
      undo: "decision undone",
      "ask-clarification": "sent for clarification"
    };
    const payload = {
      reason: action === "approve"
        ? "DM approved the client registration from the Approvals module."
        : action === "reject"
          ? "DM rejected the client registration from the Approvals module."
          : "DM requested clarification for this client registration.",
      notes: action === "ask-clarification"
        ? "Please clarify the registration details before ACME Global Hub activates portal access."
        : "Action recorded from the DM Approvals module.",
      metadata: {
        source: "dm_approvals",
        queue: "client_registration_approvals",
        client_name: row.clientName || row.title || ""
      }
    };
    await api(`/api/recruitment-services/clients/${clientId}/${action === "undo" ? "undo-decision" : action}`, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    try {
      clearApiSessionCache();
    } catch {
      // ignore storage errors
    }
    setNotice(`${row.clientName || row.title || "Client registration"} ${actionLabels[action] || "updated"}.`);
    await loadBootstrap();
  }

  async function changeMaintenanceIdentity(userId) {
    if (!userId || Number(userId) === Number(auth?.actor?.id) || identitySwitching) return;
    setIdentitySwitching(true);
    setError("");
    try {
      const next = await api("/api/auth/admin/impersonate", {
        method: "POST",
        body: JSON.stringify({ user_id: Number(userId) })
      });
      const nextRole = displayRoleLabel(next.role || next.actor?.role || "Recruiter");
      const profile = roleProfile(nextRole);
      const nextModule = profile.defaultModule || "command";
      try {
        clearApiSessionCache();
      } catch {
        // ignore storage errors
      }
      setAuth(next);
      setRole(nextRole);
      setBootstrap(null);
      setModuleData({});
      setDetail(null);
      setSelectedId(null);
      setRouteRecord(null);
      setNotice(`Maintenance view: ${next.actor?.full_name || next.actor?.email}.`);
      setRouteState({ module: nextModule, detailType: null, detailId: null });
      setActive(nextModule);
      window.history.pushState({}, "", modulePath(nextModule));
    } catch (switchError) {
      setError(switchError.message || "Could not open the employee maintenance view");
    } finally {
      setIdentitySwitching(false);
    }
  }

  async function returnToSuperAdmin() {
    if (identitySwitching) return;
    setIdentitySwitching(true);
    setError("");
    try {
      const next = await api("/api/auth/admin/return", { method: "POST", body: JSON.stringify({}) });
      clearApiSessionCache();
      setAuth(next);
      setRole("Admin");
      setBootstrap(null);
      setModuleData({});
      setDetail(null);
      setSelectedId(null);
      setRouteRecord(null);
      setNotice("Returned to Super Admin.");
      setRouteState({ module: "command", detailType: null, detailId: null });
      setActive("command");
      window.history.pushState({}, "", modulePath("command"));
    } catch (returnError) {
      setError(returnError.message || "Could not return to Super Admin");
    } finally {
      setIdentitySwitching(false);
    }
  }

  function changePreviewRole(nextRole) {
    const profile = roleProfile(nextRole);
    const nextModule = profile.defaultModule || "command";
    setRole(nextRole);
    setRouteState({ module: nextModule, detailType: null, detailId: null });
    setActive(nextModule);
    setSelectedId(null);
    window.history.pushState({}, "", modulePath(nextModule));
  }

  const assignmentDetailPage = active === "service-assignments" && routeState.detailType === "service_assignment";
  const focusedContent = useMemo(() => {
    if (assignmentDetailPage) {
      return <ServiceAssignmentWorkspace key={`${role}-${auth?.actor?.id}-${routeState.detailId}`} id={routeState.detailId} role={role} onNavigate={navigateForRole} />;
    }
    if (recruitmentServicesRouteKeys.has(active)) {
      return <RecruitmentServicesModule section={active} role={role} onNavigate={navigateForRole} />;
    }
    if (!bootstrap) return null;
    const emptyWorkspace = bootstrap.requisitions.length === 0;
    const refreshDetail = async (next, options) => {
      if (next) setDetail(next);
      await loadBootstrap();
      await loadModuleData(active);
      const detailId = next?.id || selectedId;
      if (detailId) await loadDetail(detailId, options);
    };
    if (active === "requisitions") {
      return (
        <RequisitionsModule
          bootstrap={bootstrap}
          detail={detail}
          detailLoading={detailLoading}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          search={search}
          filter={filter}
          setFilter={setFilter}
          role={role}
          onCreate={openCreateRequisitionDialog}
          onEdit={openEditRequisitionDialog}
          onRepost={repostRequisition}
          refreshDetail={refreshDetail}
          onNavigate={navigateForRole}
          isDetailRoute={routeState.detailType === "requisition" && Boolean(routeState.detailId)}
        />
      );
    }
    if (active === "job-postings") {
      return (
        <JobPostingsModule
          data={moduleData["job-postings"]}
          loading={moduleLoading}
          search={search}
          onPublish={publishJobPosting}
          onAction={jobPostingAction}
          onPlan={planJobPostings}
          onSaveDraft={saveJobPostingDraft}
          onEditRequisition={openEditRequisitionDialog}
          onRepostRequisition={repostRequisition}
          onNavigate={navigateForRole}
          detailId={routeState.detailType === "job_posting" ? routeState.detailId : null}
        />
      );
    }
    if (active === "applicant-portal") return <ApplicantPortal onSubmitted={() => {
      loadBootstrap();
      loadModuleData("candidates");
      loadModuleData("pipeline");
    }} />;
    if (active === "candidates") {
      return (
        <CandidatesModuleInteractive
          addingCandidate={routeState.view === "new"}
          intelligencePanel={
            <AiEnhancementPanel
              moduleKey="candidates"
              bootstrap={bootstrap}
              moduleData={moduleData}
              detail={detail}
              onNavigate={navigateForRole}
            />
          }
          data={moduleData.candidates}
          loading={moduleLoading}
          role={role}
          search={search}
          onNavigate={navigateForRole}
          requisitions={bootstrap?.requisitions || []}
          onAttachCandidate={(candidate, requisitionId) => api(`/api/requisitions/${requisitionId}/applications`, {
            method: "POST",
            body: JSON.stringify({ candidate_id: candidate.id, stage: "Applied", source: candidate.source || "Talent Pool" })
          })}
          onCandidateChanged={refreshCandidateWorkspace}
          onApplicationTransition={advancePipelineApplication}
          onCandidateCreated={async () => {
            await loadBootstrap();
            await loadModuleData("candidates");
            await loadModuleData("ai-screening-tests", { force: true });
            await loadModuleData("ai-interview-calls", { force: true });
            await loadModuleData("interviews", { force: true });
          }}
        />
      );
    }
    if (active === "add-profiles") {
      return (
        <AddProfilesModule
          data={moduleData["add-profiles"]}
          loading={moduleLoading}
          onCreated={async () => {
            await loadBootstrap();
            await loadModuleData("add-profiles", { force: true });
            await loadModuleData("candidates", { force: true });
          }}
        />
      );
    }
    if (active === "pipeline") return (
      <PipelineModule
        data={moduleData.pipeline}
        loading={moduleLoading}
        role={role}
        search={search}
        onAdvance={advancePipelineApplication}
        onNavigate={navigateForRole}
        onScheduled={async () => {
          await loadBootstrap();
          await loadModuleData("pipeline");
          await loadModuleData("interviews");
          return loadModuleData("planner");
        }}
      />
    );
    if (active === "interviews") {
      return (
        <InterviewsModule
          data={moduleData.interviews}
          loading={moduleLoading}
          role={role}
          search={search}
          onOutcome={updateInterviewOutcome}
          onNavigate={navigateForRole}
          detailId={routeState.detailType === "interview" ? routeState.detailId : null}
          onScheduled={async () => {
            await loadBootstrap();
            return loadModuleData("interviews", { force: true });
          }}
        />
      );
    }
    if (active === "offers") return <OffersModule data={moduleData.offers} loading={moduleLoading} role={role} search={search} onSendSignature={sendOfferSignature} onNavigate={navigateForRole} />;
    if (active === "preboarding") return <PreboardingModule data={moduleData.preboarding} loading={moduleLoading} role={role} search={search} onToggle={togglePreboardingTask} onNavigate={navigateForRole} />;
    if (active === "planner") return <PlannerModule data={moduleData.planner} loading={moduleLoading} bootstrap={bootstrap} role={role} onNavigate={navigateForRole} />;
    if (active === "agencies") return (
      <AgenciesModule
        data={moduleData.agencies}
        loading={moduleLoading}
        search={search}
        onFollowUp={agencyFollowUp}
        onAssignRequisition={agencyAssignRequisition}
        busyAgencyId={busyAgencyId}
        assigningAgencyId={assigningAgencyId}
        followUpResult={agencyFollowUpResult}
        requisitions={bootstrap.requisitions || []}
        onNavigate={navigateForRole}
      />
    );
    if (active === "talent-pools") return <TalentPoolsModule data={moduleData["talent-pools"]} loading={moduleLoading} search={search} onGenerate={generateTalentPool} onNavigate={navigateForRole} />;
    if (active === "client-notifications") return <ClientNotificationsModule bootstrap={bootstrap} onNavigate={navigateForRole} />;
    if (active === "integrations") return <IntegrationsModule data={moduleData.integrations} loading={moduleLoading} search={search} />;
    if (active === "operations") return <OperationsModule data={moduleData.operations} loading={moduleLoading} onRefresh={() => loadModuleData("operations", { force: true })} />;
    if (active === "admin") return <AdminModule data={moduleData.admin} loading={moduleLoading} onNavigate={navigateForRole} currentUserId={auth?.actor?.id} onStaffChanged={loadBootstrap} />;
    if (active === "ai-insights") return <AiInsightsModule data={moduleData["ai-insights"] || bootstrap.aiInsights} requisitions={bootstrap.requisitions} onNavigate={navigateForRole} onRefresh={() => loadModuleData("ai-insights", { force: true })} />;
    if (active === "ai-screening-tests") return <AiScreeningModule data={moduleData["ai-screening-tests"] || bootstrap.aiInsights} onNavigate={navigateForRole} onRefresh={() => loadModuleData("ai-screening-tests", { force: true })} />;
    if (active === "ai-interview-calls") return <AiCallsModule data={moduleData["ai-interview-calls"] || bootstrap.aiInsights} onNavigate={navigateForRole} onRefresh={() => loadModuleData("ai-interview-calls", { force: true })} />;
    if (active === "command" && role === "Recruiter") {
      return (
        <>
          <ModuleHeader
            eyebrow="Recruiter delivery"
            title="Recruiter Command Center"
            description="Own-assignment workspace for candidate sourcing, screening, shortlist preparation, interview follow-up, offers, joining, and AI delivery guidance."
          />
          <RecruiterCommandCenter bootstrap={bootstrap} onNavigate={navigateForRole} />
        </>
      );
    }
    if (active === "sales-command") {
      return (
        <>
          <ModuleHeader
            eyebrow="Sales workspace"
            title="Sales Command Center"
            description="Own-client command view for Sales - Business Development Managers."
          />
          <SalesCommandCenter bootstrap={bootstrap} onNavigate={navigateForRole} />
        </>
      );
    }
    if (active === "dm-approvals") {
      return (
        <>
          <ModuleHeader
            eyebrow="Divisional approval control"
            title="Approvals"
            description="Review approval requests arriving from client intake, sales/commercial workflows, and recruiter delivery before opening the right action module."
          />
          <DmApprovalModulesPanel
            bootstrap={bootstrap}
            pipelineData={moduleData.pipeline}
            onNavigate={navigateForRole}
            onRefresh={loadBootstrap}
            onClientRegistrationAction={runDmClientRegistrationAction}
            onClientRequirementAction={async (row, decision) => {
              await api(`/api/recruitment-services/requirements/${row.id}/review${decision === "undo" ? "/undo" : ""}`, {
                method: "POST",
                body: JSON.stringify(decision === "undo" ? {} : {
                  decision: decision === "approve" ? "Approve" : "Reject",
                  reason: decision === "approve"
                    ? "DM approved scope, priority, and delivery readiness from the Approvals module."
                    : "DM rejected the client requisition from the Approvals module.",
                  notes: "Decision recorded directly from the DM Approvals queue.",
                  metadata: { source: "dm_approvals", queue: "client_requisition_approvals" }
                })
              });
              setNotice(`${row.requirementCode || row.requirementTitle || "Client requisition"} ${decision === "undo" ? "decision was undone" : `was ${decision === "approve" ? "approved" : "rejected"} by the Divisional Manager`}.`);
              await loadBootstrap();
              await loadModuleData("client-requirements", { force: true });
            }}
            onRequisitionApprovalAction={async (row, decision) => {
              await api(`/api/requisitions/${row.id}/${decision === "undo" ? "approval/undo" : "approve"}`, {
                method: "POST",
                body: JSON.stringify(decision === "undo" ? {} : {
                  decision: decision === "approve" ? "Approved" : "Rejected",
                  comments: decision === "approve"
                    ? "Approved directly from the DM Approvals queue."
                    : "Rejected directly from the DM Approvals queue."
                })
              });
              setNotice(`${row.requirementCode || row.requirementTitle || "Client requisition"} ${decision === "undo" ? "decision was undone" : `was ${decision === "approve" ? "approved" : "rejected"} by the Divisional Manager`}.`);
              await loadBootstrap();
              await loadModuleData("requisitions", { force: true });
            }}
            onRecruiterApprovalAction={async (card, decision) => {
              await api(`/api/applications/${card.id}/dm-review`, {
                method: "POST",
                body: JSON.stringify({ decision })
              });
              setNotice(`${card.candidate?.full_name || "Candidate"} ${decision === "undo" ? "decision was undone" : `was ${decision === "approve" ? "approved" : "rejected"} by the Divisional Manager`}.`);
              await loadBootstrap();
              await loadModuleData("pipeline", { force: true });
              await loadModuleData("candidates", { force: true });
            }}
          />
        </>
      );
    }
    if (active === "analytics") {
      return (
        <>
          <ModuleHeader
            eyebrow="Operational intelligence"
            title="Recruitment Analytics"
            description="Track funnel conversion, source performance, agency SLA, and integration readiness across the enterprise recruitment workflow."
          />
          <AnalyticsPanel reports={bootstrap.reports} integrationHealth={bootstrap.integrationHealth} />
        </>
      );
    }
    if (active === "audit") {
      if (!["Admin", "Divisional Manager"].includes(auth?.role)) {
        return <EmptyModule icon={ShieldCheck} title="Audit access restricted" copy="This module is available to Super Admins and Divisional Managers." />;
      }
      return (
        <>
          <ModuleHeader
            eyebrow="Compliance evidence"
            title="Audit"
            description="Review immutable activity history, auth events, workflow actions, and actor attribution for enterprise governance."
          />
          <AuditPanel detailId={routeState.detailType === "audit" ? routeState.detailId : null} onNavigate={navigateForRole} />
        </>
      );
    }
    return (
      <>
        <ModuleHeader
          eyebrow="Executive overview"
          title={`${role === "Admin" ? "Super Admin" : role} Command Center`}
          description="A role-scoped operating dashboard for the work this user is assigned to handle."
        />
        <WorkspaceUxControls role={role} preferences={dashboardPreferences} onPreferencesChange={updateDashboardPreferences} savedViews={savedViews} onSaveView={saveCurrentView} onApplyView={applySavedView} onDeleteView={deleteSavedView} onOpenGuide={() => setOnboardingOpen(true)} />
        {dashboardPreferences.roleWorkspace && <RoleWorkspacePanel role={role} bootstrap={bootstrap} onNavigate={navigateForRole} />}
        {dashboardPreferences.metrics && <MetricsStrip metrics={bootstrap.metrics} bootstrap={bootstrap} onNavigate={navigateForRole} />}
        {dashboardPreferences.planner && <PlannerSummaryPanel summary={bootstrap.plannerSummary} onNavigate={navigateForRole} />}
        {dashboardPreferences.recent && <RecentRequisitionsPanel
          items={bootstrap.recentRequisitions || bootstrap.requisitions || []}
          pendingSummary={bootstrap.pendingApprovalRequisitions}
          onNavigate={navigateForRole}
        />}
        {emptyWorkspace && (
          <section className="panel empty-state">
            <ShieldCheck size={24} />
            <div>
              <h2>Enterprise tenant is installed with no sample data</h2>
              <p>Import master data, connect Amazon Cognito, configure AWS integration adapters, then create your first real requisition. The local database currently contains no seeded candidates, jobs, or offers.</p>
            </div>
          </section>
        )}
      </>
    );
  }, [active, auth?.actor?.id, auth?.role, bootstrap, dashboardPreferences, detail, detailLoading, filter, moduleData, moduleLoading, role, routeState.detailId, routeState.detailType, routeState.view, savedViews, search, selectedId]);

  if (isPublicClientPortal) {
    return (
      <Suspense fallback={<div className="page-loading"><Loader2 className="spin" /> Loading client portal</div>}>
        <ClientPortal />
      </Suspense>
    );
  }

  if (isCandidateAiInterview) {
    return (
      <Suspense fallback={<div className="page-loading"><Loader2 className="spin" /> Loading AI interview</div>}>
        <CandidateAiInterview />
      </Suspense>
    );
  }

  if (isCandidateAiScreening) {
    return (
      <Suspense fallback={<div className="page-loading"><Loader2 className="spin" /> Loading AI screening test</div>}>
        <CandidateAiScreening />
      </Suspense>
    );
  }

  if (isPublicRuntime && !(publicPath === "/" && window.location.hash.startsWith("#careers"))) {
    window.location.replace(portalPaths.landing);
    return null;
  }

  if (!authChecked) {
    return <div className="page-loading"><Loader2 className="spin" /> Checking secure session</div>;
  }

  if (setupStatus?.configured && window.location.hash.startsWith("#careers")) {
    return <ApplicantPortal publicSite onStaffAccess={() => {
      window.location.hash = "";
      setRouteHash("");
    }} />;
  }

  if (publicPath === "/" || publicPath === "/index.html") {
    window.history.replaceState({}, "", "/login");
    return <LoginScreen setupStatus={setupStatus} onSetupComplete={(next) => {
      window.history.pushState({}, "", modulePath(next.role === "Candidate" ? "applicant-portal" : roleProfile(displayRoleLabel(next.role || "Divisional Manager")).defaultModule));
      setSetupStatus({ configured: true, tenant: next.tenant, setup_token_required: false, setup_token_configured: true });
      setAuth(next);
      setRole(displayRoleLabel(next.role || "Divisional Manager"));
      setError("");
    }} onLogin={(next) => {
      const nextRole = displayRoleLabel(next.role || "Recruiter");
      window.history.pushState({}, "", modulePath(roleProfile(nextRole).defaultModule));
      setAuth(next);
      setRole(nextRole);
      setError("");
    }} />;
  }

  if (publicPath === "/login") {
    return <LoginScreen setupStatus={setupStatus} onSetupComplete={(next) => {
      window.history.pushState({}, "", modulePath(next.role === "Candidate" ? "applicant-portal" : roleProfile(displayRoleLabel(next.role || "Divisional Manager")).defaultModule));
      setSetupStatus({ configured: true, tenant: next.tenant, setup_token_required: false, setup_token_configured: true });
      setAuth(next);
      setRole(displayRoleLabel(next.role || "Divisional Manager"));
      setError("");
    }} onLogin={(next) => {
      const nextRole = displayRoleLabel(next.role || "Recruiter");
      window.history.pushState({}, "", modulePath(roleProfile(nextRole).defaultModule));
      setAuth(next);
      setRole(nextRole);
      setError("");
    }} />;
  }

  if (!auth?.authenticated) {
    return <LoginScreen setupStatus={setupStatus} onSetupComplete={(next) => {
      setSetupStatus({ configured: true, tenant: next.tenant, setup_token_required: false, setup_token_configured: true });
      setAuth(next);
      setRole(displayRoleLabel(next.role || "Divisional Manager"));
      setError("");
    }} onLogin={(next) => {
      setAuth(next);
      setRole(displayRoleLabel(next.role || "Recruiter"));
      setError("");
    }} />;
  }

  const routeOnlyDetail = !assignmentDetailPage && Boolean(routeState.detailType && !["requisition", "interview", "job_posting", "audit"].includes(routeState.detailType));
  const shouldBlockForBootstrap = loading && !recruitmentServicesRouteKeys.has(active);

  return (
    <div className="app-shell" dir={locale === "ar" ? "rtl" : "ltr"}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      {navOpen && <button className="mobile-nav-scrim" type="button" aria-label="Close navigation" onClick={closeNavigation} />}
      <Sidebar active={active} setActive={navigateForRole} role={role}
        canReadAudit={["Admin", "Divisional Manager"].includes(auth?.role)} open={navOpen} onClose={closeNavigation} />
      <main
        ref={mainShellRef}
        className="main-shell"
        id="main-content"
        tabIndex={-1}
        onKeyDownCapture={relayKeyboardToMainScroll}
      >
        <CommandBar
          tenant={bootstrap?.tenant}
          role={role}
          identityOptions={bootstrap?.masterData?.users || []}
          onIdentityChange={role === "Admin" && !auth?.impersonation?.active ? changeMaintenanceIdentity : undefined}
          onReturnIdentity={auth?.impersonation?.active ? returnToSuperAdmin : undefined}
          identitySwitching={identitySwitching}
          locale={locale}
          setLocale={setLocale}
          search={search}
          setSearch={setSearch}
          onCreate={openCreateRequisitionDialog}
          auth={auth}
          onLogout={logout}
          onNavigateRoute={navigateForRole}
          active={active}
          onToggleNav={() => setNavOpen(true)}
          navOpen={navOpen}
        />
        <div className="main-content-scroll" ref={mainContentScrollRef}>
          {error && <div className="error-banner" role="alert">{error}</div>}
          {notice && <div className="success-banner" role="status" aria-live="polite">{notice}</div>}
          {shouldBlockForBootstrap ? (
            <div className="page-loading"><Loader2 className="spin" /> Loading ACME Global Hub recruitment workspace</div>
          ) : (
            <div className={cx("focused-layout", `module-${active}`, assignmentDetailPage && "assignment-detail-layout")}>
              <div className="focused-main">
                {!assignmentDetailPage && <RouteRecordPanel
                  data={routeRecord}
                  loading={routeRecordLoading}
                  fullPage={routeOnlyDetail}
                  role={role}
                  onNavigate={navigateForRole}
                  onApplicationTransition={advancePipelineApplication}
                  onOfferSignature={sendOfferSignature}
                  onCandidateChanged={refreshCandidateWorkspace}
                  onEditRequisition={openEditRequisitionDialog}
                  onRepostRequisition={repostRequisition}
                  onClose={() => navigateForRole(active)}
                />}
                {!routeOnlyDetail && (
                  <ModuleErrorBoundary moduleKey={active}>
                    <Suspense fallback={<div className="page-loading"><Loader2 className="spin" /> Loading module</div>}>
                      {focusedContent}
                    </Suspense>
                  </ModuleErrorBoundary>
                )}
              </div>
              {!routeOnlyDetail && active !== "candidates" && (!recruitmentServicesRouteKeys.has(active) || active === "recruitment-services") && (
                <AiEnhancementPanel
                  moduleKey={active}
                  bootstrap={bootstrap}
                  moduleData={moduleData}
                  detail={detail}
                  onNavigate={navigateForRole}
                />
              )}
            </div>
          )}
        </div>
      </main>
      <CreateRequisitionDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setDialogMode("create");
          setDialogSeed(null);
        }}
        masterData={bootstrap?.masterData}
        role={role}
        mode={dialogMode}
        initialData={dialogSeed}
        onCreated={(created) => {
          setDetail(created);
          setSelectedId(created.id);
          setNotice(`${created.req_code || "Requisition"} created and routed for approval.`);
          loadBootstrap();
          navigateForRole(`/app/requisitions/${created.id}`);
        }}
        onSaved={(saved) => {
          setDetail(saved);
          setSelectedId(saved.id);
          setNotice(`${saved.req_code || "Requisition"} was updated.`);
          loadBootstrap();
          loadModuleData("requisitions");
          loadModuleData("job-postings");
          navigateForRole(`/app/requisitions/${saved.id}`);
        }}
      />
      <RoleOnboarding role={role} open={onboardingOpen} onClose={closeOnboarding} />
      <PipelineTransitionDialog
        request={pendingTransition}
        onCancel={() => setPendingTransition(null)}
        onConfirm={confirmPipelineTransition}
      />
    </div>
  );
}
