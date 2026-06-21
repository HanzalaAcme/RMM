import { useEffect, useMemo, useState } from "react";
import EmptyModule from "./components/Common/EmptyModule.jsx";
import ModuleErrorBoundary from "./components/Common/ModuleErrorBoundary.jsx";
import ModuleHeader from "./components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "./components/Common/OperationalRecordPanel.jsx";
import StatusPill from "./components/Common/StatusPill.jsx";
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
  ClipboardCheck,
  Database,
  FileSignature,
  FileUp,
  Filter,
  Globe2,
  Info,
  LayoutDashboard,
  Link2,
  ListChecks,
  Loader2,
  LockKeyhole,
  Menu,
  Megaphone,
  Plus,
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
import AdminModule from "./modules/Admin/index.jsx";
import AgenciesModule from "./modules/Agencies/index.jsx";
import AiInsightsModule from "./modules/AiInsights/index.jsx";
import AnalyticsPanel from "./modules/Analytics/index.jsx";
import AuditPanel from "./modules/Audit/index.jsx";
import CandidatesModuleInteractive from "./modules/Candidates/index.jsx";
import IntegrationsModule from "./modules/Integrations/index.jsx";
import InterviewsModule from "./modules/Interviews/index.jsx";
import JobPostingsModule from "./modules/JobPostings/index.jsx";
import OffersModule from "./modules/Offers/index.jsx";
import PipelineModule from "./modules/Pipeline/index.jsx";
import PlannerModule from "./modules/Planner/index.jsx";
import PreboardingModule from "./modules/Preboarding/index.jsx";
import RequisitionsModule from "./modules/Requisitions/index.jsx";
import TalentPoolsModule from "./modules/TalentPools/index.jsx";
import RecruitmentServicesModule from "./modules/recruitment-services/index.jsx";

const appMode = import.meta.env.VITE_APP_MODE || import.meta.env.MODE || "development";
const demoRolePreviewEnabled = appMode !== "production";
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
  return roleProfiles[role] || roleProfiles.Recruiter;
}

function visibleNavItems(role) {
  const allowed = new Set(roleProfile(role).nav);
  return navItems.filter((item) => allowed.has(item.key));
}

const stageOrder = ["Applied", "Screening", "HM Review", "Interview", "Offer", "Pre-boarding", "Hired"];

const moduleEndpointMap = {
  "job-postings": "/api/job-postings",
  candidates: "/api/candidates",
  pipeline: "/api/pipeline",
  interviews: "/api/interviews",
  offers: "/api/offers",
  preboarding: "/api/preboarding",
  planner: "/api/planner",
  agencies: "/api/agencies",
  "talent-pools": "/api/talent-pools",
  integrations: "/api/integrations",
  admin: "/api/admin/master-data",
  "ai-insights": "/api/ai-insights"
};

function modulePath(key) {
  return `/app/${key === "command" ? "command" : key}`;
}

function parseAppRoute(pathname = window.location.pathname) {
  const cleanPathname = String(pathname).split("?")[0].split("#")[0];
  const parts = cleanPathname.split("/").filter(Boolean);
  if (parts[0] !== "app") return { module: "command", detailType: null, detailId: null };
  const module = parts[1] || "command";
  if (module === "pipeline" && parts[2] === "applications" && parts[3]) {
    return { module: "pipeline", detailType: "application", detailId: Number(parts[3]) };
  }
  if (module === "offers" && parts[2] && parts[3] === "signature") {
    return { module: "offers", detailType: "offer_signature", detailId: Number(parts[2]) };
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
    audit: "audit"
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

function slug(value) {
  return String(value).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function AcmeLogo({ subtitle = "GLOBAL HUB", surface = "dark", fullBrand = false }) {
  return (
    <div className={cx("acme-logo", surface === "light" && "light", fullBrand && "full-brand")}>
      <img className="acme-logo-image" src="/acme-global-logo.png" alt="ACME GlobalRaas360" />
      {!fullBrand && (
        <div className="acme-logo-copy">
          <strong>ACME</strong>
          <span>{subtitle}</span>
        </div>
      )}
    </div>
  );
}

function LoginScreen({ onLogin, setupStatus, onSetupComplete }) {
  const [mode, setMode] = useState(() => window.location.hash.startsWith("#careers") ? "apply" : "staff");
  const [staffEmail, setStaffEmail] = useState("omar.siddiqui@acme.example");
  const [bootstrapEmail, setBootstrapEmail] = useState("admin@acme.example");
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("mariam.alfahim@example.com");
  const [otp, setOtp] = useState("");
  const [challenge, setChallenge] = useState(null);
  const [setup, setSetup] = useState({
    setup_token: "",
    tenant_code: "acme-global",
    tenant_name: "ACME GlobalRaas360",
    region: "GCC/MEA",
    company_name: "ACME GlobalRaas360 Holding",
    country: "United Arab Emirates",
    currency: "AED",
    admin_name: "System Administrator",
    admin_email: "admin@acme.example"
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const enterpriseBootstrap = setupStatus?.configured && !setupStatus?.dev_auth_enabled;

  async function staffLogin(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const auth = await api(enterpriseBootstrap ? "/api/auth/staff/setup-bootstrap" : "/api/auth/staff/dev-login", {
        method: "POST",
        body: JSON.stringify(enterpriseBootstrap
          ? { email: bootstrapEmail, setup_token: bootstrapToken.trim() }
          : { email: staffEmail })
      });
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
      setOtp(next.dev_otp || "");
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
            <label>Admin name<input value={setup.admin_name} onChange={(event) => setSetup({ ...setup, admin_name: event.target.value })} /></label>
            <label>Admin email<input value={setup.admin_email} onChange={(event) => setSetup({ ...setup, admin_email: event.target.value })} /></label>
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
        <div className="brand large">
          <AcmeLogo subtitle="Secure talent workspace" surface="light" />
        </div>
        <div className="login-copy">
          <h1>Sign in to Recruitment Management</h1>
          <p>{enterpriseBootstrap ? "Use the local admin password while Entra ID is being connected. Remove bootstrap access from the runtime after enterprise identity is configured." : "Workforce access uses Entra-style staff sessions. Candidate access uses an External ID email OTP flow for the local demo."}</p>
          {enterpriseBootstrap && <p className="auth-note">Demo login is disabled. Staff access requires the admin email and local admin password.</p>}
        </div>
        <div className="login-tabs three" role="tablist">
          <button className={mode === "staff" ? "active" : ""} type="button" onClick={() => setMode("staff")}>Staff</button>
          <button className={mode === "candidate" ? "active" : ""} type="button" onClick={() => setMode("candidate")}>Candidate</button>
          <button className={mode === "apply" ? "active" : ""} type="button" onClick={() => setMode("apply")}>Apply</button>
        </div>
        {mode === "staff" ? (
          <form className="login-form" onSubmit={staffLogin}>
            {enterpriseBootstrap ? (
              <>
                <label>Admin email
                  <input value={bootstrapEmail} onChange={(event) => setBootstrapEmail(event.target.value)} />
                </label>
                <label>Password
                  <input type="password" value={bootstrapToken} onChange={(event) => setBootstrapToken(event.target.value)} />
                </label>
              </>
            ) : (
              <label>Demo staff identity
                <select value={staffEmail} onChange={(event) => setStaffEmail(event.target.value)}>
                  <option value="omar.siddiqui@acme.example">Omar Siddiqui - Recruiter</option>
                  <option value="amina.hassan@acme.example">Amina Hassan - TA Lead/Admin</option>
                  <option value="faisal.alkarim@acme.example">Faisal Al-Karim - Finance</option>
                  <option value="leila.mansour@acme.example">Leila Mansour - Hiring Manager</option>
                </select>
              </label>
            )}
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? <Loader2 className="spin" size={16} /> : <UserCheck size={16} />}
              {enterpriseBootstrap ? "Open admin workspace" : "Continue"}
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
        <div className="login-assurance">
          <ShieldCheck size={17} />
          <span>Sessions, refresh tokens, revocations, auth events, rate limits, and audit trails are persisted in SQL.</span>
        </div>
      </section>
    </main>
  );
}

function ApplicantPortal({ embedded = false, publicSite = false, onStaffAccess, onSubmitted }) {
  const [careers, setCareers] = useState(null);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [selectedPostingId, setSelectedPostingId] = useState(null);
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
      const hashPosting = Number(window.location.hash.match(/^#careers\/(\d+)/)?.[1]);
      setSelectedPostingId((current) => current || hashPosting || data.jobs?.[0]?.posting_id || null);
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
  const selectedJob = jobs.find((job) => job.posting_id === Number(selectedPostingId)) || filteredJobs[0] || null;
  const departments = new Set(jobs.map((job) => job.department).filter(Boolean));
  const locations = new Set(jobs.map((job) => `${job.city}, ${job.country}`).filter((value) => value !== ", "));
  const portalStats = [
    { label: "Open roles", value: jobs.length, helper: "Published by HR" },
    { label: "Departments", value: departments.size, helper: "Hiring teams" },
    { label: "Locations", value: locations.size, helper: "Career-site regions" }
  ];
  const intakeSteps = [
    { icon: BriefcaseBusiness, title: "Choose role", copy: "Browse published requisitions from the HR system." },
    { icon: FileUp, title: "Submit profile", copy: "Share contact details, salary context, skills, and CV." },
    { icon: ShieldCheck, title: "Consent captured", copy: "Your permission and document metadata are written to SQL." },
    { icon: ClipboardCheck, title: "HR review", copy: "Recruiters see the application in candidates and pipeline." }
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
              <p>When HR publishes a Career Site posting, it appears here automatically and the application form opens for that role.</p>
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
                <span>I consent to ACME processing my application, resume, and recruitment communications for this role.</span>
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
              <p>Select a published role to open the resume upload and applicant questionnaire. Until HR publishes a real role, this stays connected but closed.</p>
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
            <p>Published roles are pulled from the recruitment system, and every application goes straight into the HR pipeline with resume, consent, and audit records intact.</p>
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

function Sidebar({ active, setActive, role, open = false, onClose = () => {} }) {
  const items = visibleNavItems(role);
  const itemByKey = Object.fromEntries(items.map((item) => [item.key, item]));
  const groupedItems = navSections
    .map((section) => ({ ...section, items: section.keys.map((key) => itemByKey[key]).filter(Boolean) }))
    .filter((section) => section.items.length);
  return (
    <aside id="rmm-sidebar" className={cx("sidebar", open && "open")} aria-label="RMM navigation">
      <div className="brand">
        <AcmeLogo fullBrand />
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
                  <Icon size={20} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="sidebar-foot">
        <LockKeyhole size={16} />
        <span>PII masking follows role scope</span>
      </div>
    </aside>
  );
}

function CommandBar({ tenant, role, onRoleChange, locale, setLocale, search, setSearch, roles, onCreate, auth, onLogout, onNavigateRoute, active, onToggleNav, navOpen }) {
  const canCreate = ["Admin", "TA Lead", "Recruiter", "Hiring Manager"].includes(role);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState({ notifications: [], unread_count: 0 });
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const groupedResults = searchResults?.groups ? Object.entries(searchResults.groups).flatMap(([group, rows]) => rows.map((row) => ({ ...row, group }))) : [];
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

  async function openNotifications() {
    setNotificationOpen((value) => !value);
    setUserMenuOpen(false);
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
        <img className="tenant-logo" src="/acme-global-logo.png" alt="ACME GlobalRaas360" />
        <span>{tenant?.region || "GCC/MEA"}</span>
        <strong>{tenant?.name === "ACME Global" ? "ACME GlobalRaas360" : tenant?.name || "ACME GlobalRaas360"}</strong>
      </div>
      <div className="global-search-wrap">
        <label className="search-box">
          <Search size={17} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onFocus={() => setSearchOpen(Boolean(groupedResults.length))}
            onKeyDown={(event) => {
              if (event.key === "Escape") setSearchOpen(false);
            if (event.key === "Enter" && groupedResults[0]) openSearchResult(groupedResults[0]);
          }}
            placeholder="Search every module, client, requisition, candidate, invoice..."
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
      <div className="command-actions">
        {demoRolePreviewEnabled ? (
          <label className="select-wrap demo-role-preview">
            <span>Demo role preview</span>
            <select value={role} onChange={(event) => onRoleChange(event.target.value)} aria-label="Demo role preview">
              {(roles || ["Recruiter"]).map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
        ) : (
          <StatusPill value={role} />
        )}
        <button className="icon-button" type="button" onClick={() => onNavigateRoute?.("/app/admin")} title="Open tenant and region settings">
          <Globe2 size={18} />
        </button>
        <button className="icon-button notification-button" type="button" title="Notifications" onClick={openNotifications} aria-expanded={notificationOpen}>
          <Bell size={18} />
          {notifications.unread_count ? <span>{notifications.unread_count}</span> : null}
        </button>
        <button className="icon-button" type="button" title={`Signed in as ${auth?.actor?.full_name || auth?.actor?.email || "user"}`} onClick={() => { setUserMenuOpen((value) => !value); setNotificationOpen(false); }} aria-expanded={userMenuOpen}>
          <UserCheck size={18} />
        </button>
        {canCreate && active === "command" && <button className="secondary-button quick-create-button" type="button" onClick={onCreate}>
          <Plus size={17} />
          Quick create
        </button>}
      </div>
      {notificationOpen && (
        <div className="header-drawer notifications-drawer">
          <div className="drawer-head">
            <strong>Notifications</strong>
            <button className="text-action" type="button" onClick={readAllNotifications}>Mark all read</button>
          </div>
          {(notifications.notifications || []).length ? notifications.notifications.map((notification) => (
            <button className={cx("notification-row", !notification.read_at && "unread")} type="button" key={notification.id} onClick={() => openNotification(notification)}>
              <strong>{notification.title}</strong>
              <span>{notification.body}</span>
              <small>{notification.severity}</small>
            </button>
          )) : (
            <p className="empty-popover">No notifications</p>
          )}
        </div>
      )}
      {userMenuOpen && (
        <div className="header-drawer user-menu">
          <strong>{auth?.actor?.full_name || auth?.actor?.email || "Signed in user"}</strong>
          <span>{role} - {tenant?.name || "Tenant"}</span>
          <small>Session managed by secure server cookies</small>
          <button className="text-action" type="button" onClick={() => setUserMenuOpen(false)}>Profile</button>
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
        value: `${req.submitted_candidates || 0} applicants`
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
        ? "These requisitions or offer actions are waiting on approval. HR should remove approval holds before publishing, interviewing, or issuing offers."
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
        value: `${req.days_open}d open`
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
        ? "These requisitions are consuming SLA time or are blocked by approval. HR should act before aging affects hiring-manager confidence."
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
        value: item.recommended_action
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
        value: `${stage.count} candidates`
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
        value: `${offer.acceptance_risk} risk`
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
        value: `${source.candidates} candidates`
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
          <div className="metric-insight-row" key={`${row.title}-${row.value}`}>
            <div>
              <strong>{row.title}</strong>
              <span>{row.meta}</span>
            </div>
            <div>
              <StatusPill value={row.status} />
              <small>{row.value}</small>
            </div>
          </div>
        )) : <p className="muted-copy">No live records currently match this KPI.</p>}
        <h3>Recommended HR actions</h3>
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
    </section>
  );
}

export default function App() {
  const [routeState, setRouteState] = useState(() => parseAppRoute());
  const [active, setActive] = useState(() => parseAppRoute().module);
  const [role, setRole] = useState("Recruiter");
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
  const [pendingTransition, setPendingTransition] = useState(null);
  const [notice, setNotice] = useState("");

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
    setLoading(true);
    setError("");
    try {
      const data = await api(`/api/bootstrap`);
      setBootstrap(data);
      setAuth(data.auth);
      setSelectedId((current) => current || data.requisitions?.[0]?.id || null);
    } catch (err) {
      if (err.message === "Authentication required") setAuth({ authenticated: false });
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id = selectedId) {
    if (!id || !auth?.authenticated) return;
    setDetailLoading(true);
    try {
      setDetail(await api(`/api/requisitions/${id}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setDetailLoading(false);
    }
  }

  async function loadModuleData(key = active) {
    const endpoint = moduleEndpointMap[key];
    if (!auth?.authenticated || !endpoint) return;
    setModuleLoading(true);
    try {
      const data = await api(`${endpoint}`);
      setModuleData((current) => ({ ...current, [key]: data }));
      return data;
    } catch (err) {
      setError(err.message);
    } finally {
      setModuleLoading(false);
    }
  }

  useEffect(() => {
    async function checkAuth() {
      try {
        const setup = await api("/api/setup/status");
        setSetupStatus(setup);
        const next = await api("/api/auth/me");
        setAuth(next);
        if (next.authenticated) setRole(next.role || "Recruiter");
      } catch {
        setAuth({ authenticated: false });
      } finally {
        setAuthChecked(true);
      }
    }
    checkAuth();
  }, []);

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
    loadDetail(selectedId);
  }, [selectedId, role, auth?.authenticated]);

  useEffect(() => {
    loadModuleData(active);
  }, [active, role, auth?.authenticated]);

  useEffect(() => {
    async function loadRouteRecord() {
      if (!auth?.authenticated || !routeState.detailType || !routeState.detailId) {
        setRouteRecord(null);
        return;
      }
      if (routeState.detailType === "requisition") return;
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
    await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    setAuth({ authenticated: false });
    setBootstrap(null);
    setDetail(null);
    setSelectedId(null);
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
    const data = await api(`/api/job-postings/${posting.id}/${action}`, {
      method: "POST",
      body: JSON.stringify({})
    });
    setModuleData((current) => ({ ...current, "job-postings": data }));
    if (action === "sync") setNotice(data.last_action?.summary || `Provider sync requested for ${posting.requisition_title}.`);
    if (action === "withdraw") setNotice(`${posting.requisition_title} was withdrawn from ${posting.channel}.`);
    await loadBootstrap();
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
    setPendingTransition(null);
    await loadBootstrap();
    await loadModuleData("pipeline");
    await loadModuleData("candidates");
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
    const data = await api(`/api/interviews/${interview.id}/outcome`, {
      method: "POST",
      body: JSON.stringify({ outcome, score: outcome === "Passed" ? Math.max(75, Number(interview.score || 75)) : Number(interview.score || 70) })
    });
    setModuleData((current) => ({ ...current, interviews: data }));
    await loadBootstrap();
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

  function changeRole(nextRole) {
    setRole(nextRole);
    const profile = roleProfile(nextRole);
    window.history.pushState({}, "", modulePath(profile.defaultModule));
    setRouteState({ module: profile.defaultModule, detailType: null, detailId: null });
    setActive(profile.defaultModule);
    setSearch("");
    setFilter("All");
  }

  const focusedContent = useMemo(() => {
    if (!bootstrap) return null;
    const emptyWorkspace = bootstrap.requisitions.length === 0;
    const refreshDetail = async (next) => {
      if (next) setDetail(next);
      await loadBootstrap();
      await loadModuleData(active);
      const detailId = next?.id || selectedId;
      if (detailId) await loadDetail(detailId);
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
          onEditRequisition={openEditRequisitionDialog}
          onRepostRequisition={repostRequisition}
          onNavigate={navigateForRole}
        />
      );
    }
    if (active === "applicant-portal") return <ApplicantPortal onSubmitted={() => {
      loadBootstrap();
      loadModuleData("candidates");
      loadModuleData("pipeline");
    }} />;
    if (recruitmentServicesRouteKeys.has(active)) {
      return <RecruitmentServicesModule section={active} onNavigate={navigateForRole} />;
    }
    if (active === "candidates") {
      return (
        <CandidatesModuleInteractive
          data={moduleData.candidates}
          loading={moduleLoading}
          role={role}
          search={search}
          onNavigate={navigateForRole}
          onApplicationTransition={advancePipelineApplication}
        />
      );
    }
    if (active === "pipeline") return (
      <PipelineModule
        data={moduleData.pipeline}
        loading={moduleLoading}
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
          search={search}
          onOutcome={updateInterviewOutcome}
          onNavigate={navigateForRole}
          onScheduled={async () => {
            await loadBootstrap();
            return loadModuleData("interviews");
          }}
        />
      );
    }
    if (active === "offers") return <OffersModule data={moduleData.offers} loading={moduleLoading} search={search} onSendSignature={sendOfferSignature} onNavigate={navigateForRole} />;
    if (active === "preboarding") return <PreboardingModule data={moduleData.preboarding} loading={moduleLoading} search={search} onToggle={togglePreboardingTask} onNavigate={navigateForRole} />;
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
    if (active === "integrations") return <IntegrationsModule data={moduleData.integrations} loading={moduleLoading} search={search} />;
    if (active === "admin") return <AdminModule data={moduleData.admin} loading={moduleLoading} onNavigate={navigateForRole} />;
    if (active === "ai-insights") return <AiInsightsModule data={moduleData["ai-insights"] || bootstrap.aiInsights} requisitions={bootstrap.requisitions} onNavigate={navigateForRole} />;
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
      return (
        <>
          <ModuleHeader
            eyebrow="Compliance evidence"
            title="Audit"
            description="Review immutable activity history, auth events, workflow actions, and actor attribution for enterprise governance."
          />
          <AuditPanel audit={bootstrap.audit} onNavigate={navigateForRole} />
        </>
      );
    }
    return (
      <>
        <ModuleHeader
          eyebrow="Executive overview"
          title={`${role} Command Center`}
          description="A role-scoped operating dashboard for the work this user is assigned to handle."
        />
        <RoleWorkspacePanel role={role} bootstrap={bootstrap} onNavigate={navigateForRole} />
        <MetricsStrip metrics={bootstrap.metrics} bootstrap={bootstrap} onNavigate={navigateForRole} />
        <PlannerSummaryPanel summary={bootstrap.plannerSummary} onNavigate={navigateForRole} />
        <RecentRequisitionsPanel
          items={bootstrap.recentRequisitions || bootstrap.requisitions || []}
          pendingSummary={bootstrap.pendingApprovalRequisitions}
          onNavigate={navigateForRole}
        />
        {emptyWorkspace && (
          <section className="panel empty-state">
            <ShieldCheck size={24} />
            <div>
              <h2>Enterprise tenant is installed with no sample data</h2>
              <p>Import master data, connect Entra ID, configure integration adapters, then create your first real requisition. The local database currently contains no seeded candidates, jobs, or offers.</p>
            </div>
          </section>
        )}
      </>
    );
  }, [active, bootstrap, detail, detailLoading, filter, moduleData, moduleLoading, role, search, selectedId]);

  if (!authChecked) {
    return <div className="page-loading"><Loader2 className="spin" /> Checking secure session</div>;
  }

  if (setupStatus?.configured && window.location.hash.startsWith("#careers")) {
    return <ApplicantPortal publicSite onStaffAccess={() => {
      window.location.hash = "";
      setRouteHash("");
    }} />;
  }

  if (!auth?.authenticated) {
    return <LoginScreen setupStatus={setupStatus} onSetupComplete={(next) => {
      setSetupStatus({ configured: true, tenant: next.tenant, setup_token_required: false, setup_token_configured: true });
      setAuth(next);
      setRole(next.role || "Admin");
      setError("");
    }} onLogin={(next) => {
      setAuth(next);
      setRole(next.role || "Recruiter");
      setError("");
    }} />;
  }

  const routeOnlyDetail = Boolean(routeState.detailType && routeState.detailType !== "requisition");

  return (
    <div className="app-shell" dir={locale === "ar" ? "rtl" : "ltr"}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      {navOpen && <button className="mobile-nav-scrim" type="button" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}
      <Sidebar active={active} setActive={navigateForRole} role={role} open={navOpen} onClose={() => setNavOpen(false)} />
      <main className="main-shell" id="main-content" tabIndex={-1}>
        <CommandBar
          tenant={bootstrap?.tenant}
          role={role}
          onRoleChange={changeRole}
          locale={locale}
          setLocale={setLocale}
          search={search}
          setSearch={setSearch}
          roles={bootstrap?.masterData?.roles}
          onCreate={openCreateRequisitionDialog}
          auth={auth}
          onLogout={logout}
          onNavigateRoute={navigateForRole}
          active={active}
          onToggleNav={() => setNavOpen(true)}
          navOpen={navOpen}
        />
        <div className="main-content-scroll">
          {error && <div className="error-banner">{error}</div>}
          {notice && <div className="success-banner">{notice}</div>}
          {loading ? (
            <div className="page-loading"><Loader2 className="spin" /> Loading ACME recruitment workspace</div>
          ) : (
            <div className={cx("focused-layout", `module-${active}`)}>
              <div className="focused-main">
                <RouteRecordPanel
                  data={routeRecord}
                  loading={routeRecordLoading}
                  fullPage={routeOnlyDetail}
                  onNavigate={navigateForRole}
                  onApplicationTransition={advancePipelineApplication}
                  onOfferSignature={sendOfferSignature}
                  onEditRequisition={openEditRequisitionDialog}
                  onRepostRequisition={repostRequisition}
                  onClose={() => navigateForRole(active)}
                />
                {!routeOnlyDetail && (
                  <ModuleErrorBoundary moduleKey={active}>
                    {focusedContent}
                  </ModuleErrorBoundary>
                )}
              </div>
              {!routeOnlyDetail && (!recruitmentServicesRouteKeys.has(active) || active === "recruitment-services") && (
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
      <PipelineTransitionDialog
        request={pendingTransition}
        onCancel={() => setPendingTransition(null)}
        onConfirm={confirmPipelineTransition}
      />
    </div>
  );
}
