import { useEffect, useId, useMemo, useState } from "react";
import { ArrowRightLeft, BriefcaseBusiness, ClipboardList, Database, FileUp, Link2, Loader2, Pencil, PhoneCall, Plus, Search, ShieldCheck, SlidersHorizontal, Sparkles, Unlink, UserRound, Users, X } from "lucide-react";
import { z } from "zod";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import CandidateMaintenanceDialog from "./CandidateMaintenanceDialog.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import { api, apiForm } from "../../services/api.js";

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

const closedApplicationStatuses = new Set(["Rejected", "Closed", "Withdrawn", "Client Rejected", "Removed"]);

function liveCandidateApplications(candidate) {
  return (candidate?.applications || []).filter((application) => !closedApplicationStatuses.has(application.status));
}

function removableCandidateApplications(candidate) {
  return liveCandidateApplications(candidate).filter((app) =>
    app.can_act !== false && app.stage !== "Hired" && !["Hired", "Joined", "Client Submitted", "Submitted to Client", "Client Review"].includes(app.status)
  );
}

const defaultCandidateFilters = {
  query: "",
  experience: "",
  skill: "",
  location: "",
  notice: "",
  company: "",
  status: "",
  minScore: ""
};

const emptyCandidateForm = {
  profile_type: "Candidate",
  full_name: "",
  email: "",
  phone: "",
  nationality: "Not specified",
  location: "",
  work_auth: "GCC work authorized",
  notice_period_days: 30,
  current_ctc: "",
  expected_ctc: "",
  currency: "AED",
  skills: "",
  languages: "English",
  source: "Recruiter upload",
  source_ref: "",
  resume_file_name: "",
  pending_upload_id: null,
  linkedin_url: "",
  current_company: "",
  current_designation: "",
  experience_years: "",
  certifications: [],
  summary: ""
};

function normalized(value) {
  return String(value || "").trim().toLowerCase();
}

function profileValue(candidate, keys) {
  const profile = candidate.profile || {};
  for (const key of keys) {
    if (profile[key] !== undefined && profile[key] !== null && String(profile[key]).trim()) return profile[key];
  }
  return "";
}

function candidateCurrentCompany(candidate) {
  return profileValue(candidate, ["current_company", "currentCompany", "company", "employer"]);
}

function candidateExperience(candidate) {
  const value = profileValue(candidate, ["experience_years", "experienceYears", "experience", "years_experience"]);
  const numberValue = Number.parseFloat(String(value).replace(/[^\d.]/g, ""));
  return Number.isFinite(numberValue) ? numberValue : null;
}

function candidateTopScore(candidate) {
  const scores = (candidate.applications || []).map((app) => Number(app.score || 0)).filter(Number.isFinite);
  return scores.length ? Math.max(...scores) : 0;
}

function candidateStatusValues(candidate) {
  const values = new Set([candidate.consent_flag ? "Active" : "Pending"]);
  if (candidate.screening_status) values.add(candidate.screening_status);
  (candidate.applications || []).forEach((app) => {
    if (app.status) values.add(app.status);
    if (app.stage) values.add(app.stage);
    if (app.screening_status) values.add(app.screening_status);
  });
  return [...values];
}

function candidateSearchHaystack(candidate) {
  return [
    candidate.full_name,
    candidate.email,
    candidate.phone,
    candidate.location,
    candidate.work_auth,
    candidate.source,
    candidate.source_ref,
    candidateCurrentCompany(candidate),
    candidate.skills?.join(" "),
    candidate.languages?.join(" "),
    candidate.screening_status,
    candidate.applications?.map((app) => `${app.req_code || ""} ${app.requisition_title || ""} ${app.stage || ""} ${app.status || ""} ${app.screening_status || ""} ${app.disposition_code || ""} ${app.disposition_reason || ""}`).join(" ")
  ].join(" ").toLowerCase();
}

function matchesExperience(candidate, band) {
  if (!band) return true;
  const years = candidateExperience(candidate);
  if (years === null) return false;
  if (band === "0-2") return years <= 2;
  if (band === "3-5") return years >= 3 && years <= 5;
  if (band === "6-10") return years >= 6 && years <= 10;
  if (band === "10+") return years > 10;
  return true;
}

function matchesNotice(candidate, band) {
  if (!band) return true;
  const days = Number(candidate.notice_period_days ?? 0);
  if (band === "0") return days === 0;
  if (band === "15") return days <= 15;
  if (band === "30") return days <= 30;
  if (band === "60") return days <= 60;
  if (band === "60+") return days > 60;
  return true;
}

function matchesCandidateFilters(candidate, filters, globalSearch = "") {
  const query = [globalSearch, filters.query].filter(Boolean).join(" ").trim().toLowerCase();
  if (query && !candidateSearchHaystack(candidate).includes(query)) return false;
  if (!matchesExperience(candidate, filters.experience)) return false;
  if (!matchesNotice(candidate, filters.notice)) return false;
  if (filters.skill && !(candidate.skills || []).some((skill) => normalized(skill) === normalized(filters.skill))) return false;
  if (filters.location && normalized(candidate.location) !== normalized(filters.location)) return false;
  if (filters.company && normalized(candidateCurrentCompany(candidate)) !== normalized(filters.company)) return false;
  if (filters.status && !candidateStatusValues(candidate).some((status) => normalized(status) === normalized(filters.status))) return false;
  if (filters.minScore && candidateTopScore(candidate) < Number(filters.minScore)) return false;
  return true;
}

function uniqueSorted(values) {
  return [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
}

function buildCandidateFilterOptions(candidates) {
  return {
    skills: uniqueSorted(candidates.flatMap((candidate) => candidate.skills || [])),
    locations: uniqueSorted(candidates.map((candidate) => candidate.location)),
    companies: uniqueSorted(candidates.map(candidateCurrentCompany)),
    statuses: uniqueSorted(candidates.flatMap(candidateStatusValues))
  };
}

function listFromText(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function textFromList(value) {
  return Array.isArray(value) ? value.filter(Boolean).join(", ") : String(value || "");
}

function validLinkedInProfile(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol)
      && /(^|\.)linkedin\.com$/i.test(url.hostname)
      && /^\/(?:in|pub)\/[^/]+/i.test(url.pathname)
      && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function formWithParsedResume(current, parsed = {}) {
  return {
    ...current,
    full_name: parsed.full_name || current.full_name,
    email: parsed.email || current.email,
    phone: parsed.phone || current.phone,
    location: parsed.location || current.location,
    work_auth: parsed.work_auth || current.work_auth,
    notice_period_days: parsed.notice_period_days ?? current.notice_period_days,
    current_ctc: parsed.current_ctc ?? current.current_ctc,
    expected_ctc: parsed.expected_ctc ?? current.expected_ctc,
    skills: textFromList(parsed.skills) || current.skills,
    languages: textFromList(parsed.languages) || current.languages,
    resume_file_name: parsed.resume_file_name || current.resume_file_name,
    source_ref: parsed.resume_file_name || current.source_ref,
    linkedin_url: validLinkedInProfile(parsed.linkedin_url) || validLinkedInProfile(current.linkedin_url),
    current_company: parsed.current_company || current.current_company,
    current_designation: parsed.current_designation || current.current_designation,
    experience_years: parsed.experience_years ?? current.experience_years,
    certifications: parsed.certifications?.length ? parsed.certifications : current.certifications,
    summary: parsed.summary || current.summary
  };
}

function CandidateSearchControls({ filters, setFilters, options, totalCount, resultCount }) {
  const hasFilters = Object.values(filters).some(Boolean);
  const updateFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }));

  return (
    <div className="candidate-search-panel">
      <div className="candidate-search-row">
        <label className="candidate-search-field">
          <Search size={16} />
          <input
            value={filters.query}
            onChange={(event) => updateFilter("query", event.target.value)}
            placeholder="Search by name, email, phone, skills, current company"
            aria-label="Search candidates"
          />
        </label>
        <div className="candidate-filter-summary">
          <SlidersHorizontal size={16} />
          <span>Showing</span>
          <strong>{resultCount}</strong>
          <span>of {totalCount}</span>
        </div>
      </div>
      <div className="candidate-filter-grid" aria-label="Advanced candidate filters">
        <label>
          <span>Experience</span>
          <select value={filters.experience} onChange={(event) => updateFilter("experience", event.target.value)}>
            <option value="">Any experience</option>
            <option value="0-2">0-2 years</option>
            <option value="3-5">3-5 years</option>
            <option value="6-10">6-10 years</option>
            <option value="10+">10+ years</option>
          </select>
        </label>
        <label>
          <span>Skills</span>
          <select value={filters.skill} onChange={(event) => updateFilter("skill", event.target.value)}>
            <option value="">Any skill</option>
            {options.skills.map((skill) => <option key={skill} value={skill}>{skill}</option>)}
          </select>
        </label>
        <label>
          <span>Location</span>
          <select value={filters.location} onChange={(event) => updateFilter("location", event.target.value)}>
            <option value="">Any location</option>
            {options.locations.map((location) => <option key={location} value={location}>{location}</option>)}
          </select>
        </label>
        <label>
          <span>Notice</span>
          <select value={filters.notice} onChange={(event) => updateFilter("notice", event.target.value)}>
            <option value="">Any notice</option>
            <option value="0">Immediate</option>
            <option value="15">15 days or less</option>
            <option value="30">30 days or less</option>
            <option value="60">60 days or less</option>
            <option value="60+">More than 60 days</option>
          </select>
        </label>
        <label>
          <span>Company</span>
          <select value={filters.company} onChange={(event) => updateFilter("company", event.target.value)}>
            <option value="">Any company</option>
            {options.companies.map((company) => <option key={company} value={company}>{company}</option>)}
          </select>
        </label>
        <label>
          <span>Status</span>
          <select value={filters.status} onChange={(event) => updateFilter("status", event.target.value)}>
            <option value="">Any status</option>
            {options.statuses.map((status) => <option key={status} value={status}>{status}</option>)}
          </select>
        </label>
        <label>
          <span>AI match</span>
          <select value={filters.minScore} onChange={(event) => updateFilter("minScore", event.target.value)}>
            <option value="">Any score</option>
            <option value="50">50+ score</option>
            <option value="70">70+ score</option>
            <option value="85">85+ score</option>
            <option value="95">95+ score</option>
          </select>
        </label>
        <button className="secondary-button candidate-filter-clear" type="button" onClick={() => setFilters(defaultCandidateFilters)} disabled={!hasFilters}>
          <X size={15} />
          <span>Reset</span>
        </button>
      </div>
    </div>
  );
}

export function CandidateIntakeForm({ onClose, onCreated, profileMode = false }) {
  const [form, setForm] = useState(emptyCandidateForm);
  const [busy, setBusy] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  function updateField(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function parseResume(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setError("");
    setMessage("");
    try {
      const payload = new FormData();
      payload.append("resume", file);
      const result = await apiForm("/api/candidates/parse-resume", payload);
      setForm((current) => ({
        ...formWithParsedResume(current, result.parsed),
        pending_upload_id: result.pending_upload_id || null
      }));
      if (result.warning) {
        setError(result.warning);
      } else {
        setMessage("CV parsed. Review the filled-in details before saving.");
      }
    } catch (err) {
      setError(err.message || "CV could not be parsed. You can still add the candidate manually.");
    } finally {
      setParsing(false);
      event.target.value = "";
    }
  }

  async function submitCandidate(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const payload = {
        ...form,
        intake_context: profileMode ? "shared_profile_intake" : "candidate_directory",
        notice_period_days: Number(form.notice_period_days || 0),
        current_ctc: form.current_ctc === "" ? null : Number(form.current_ctc),
        expected_ctc: form.expected_ctc === "" ? null : Number(form.expected_ctc),
        experience_years: form.experience_years === "" ? null : Number(form.experience_years),
        skills: listFromText(form.skills),
        languages: listFromText(form.languages),
        certifications: [...new Set(form.certifications.map((item) => item.trim()).filter(Boolean))]
      };
      const result = await api("/api/candidates", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      setMessage(`${result.candidate?.full_name || form.full_name} was added to the candidate queue.`);
      await onCreated?.(result.candidate);
      if (profileMode) onClose();
    } catch (err) {
      setError(err.message || "Candidate could not be added.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel candidate-add-page" onSubmit={submitCandidate}>
      <div className="candidate-add-head">
        <div>
          <span>{profileMode ? "Shared profile intake" : "Candidate intake"}</span>
          <h2>{profileMode ? "Add profile" : "Add new candidate"}</h2>
          <p>Upload a CV to prefill fields or enter the profile manually. The completed profile and its document will be stored in the shared candidate directory.</p>
        </div>
        <button className="icon-button" type="button" onClick={onClose} disabled={busy} aria-label={profileMode ? "Back to Add Profiles" : "Back to Candidates"}><X size={18} /></button>
      </div>

      <div className="candidate-add-body" aria-busy={parsing}>
        {error && <div className="error-banner">{error}</div>}
        {message && <div className="success-banner" role="status">{message}</div>}

        <label className="candidate-cv-drop">
          <FileUp size={20} />
          <span><strong>Upload CV</strong><small>{parsing ? "Parsing CV…" : form.resume_file_name || "PDF, DOC, or DOCX. Review details after auto-fill."}</small></span>
          <input type="file" aria-label="Upload CV" accept=".pdf,.doc,.docx" onChange={parseResume} disabled={parsing || busy} />
        </label>

        <div className="candidate-add-grid">
          <label><span>Profile type</span><select required value={form.profile_type} onChange={(event) => updateField("profile_type", event.target.value)}><option>Candidate</option><option>Specialist</option><option>Consultant</option><option>Contractor</option><option>Executive</option><option>Intern / Graduate</option><option>Future talent</option></select></label>
          <label><span>Full name</span><input required value={form.full_name} onChange={(event) => updateField("full_name", event.target.value)} /></label>
          <label><span>Email</span><input type="email" value={form.email} onChange={(event) => updateField("email", event.target.value)} /></label>
          <label><span>Phone</span><input value={form.phone} onChange={(event) => updateField("phone", event.target.value)} /></label>
          <label><span>Location</span><input required value={form.location} onChange={(event) => updateField("location", event.target.value)} /></label>
          <label><span>Work authorization</span><input required value={form.work_auth} onChange={(event) => updateField("work_auth", event.target.value)} /></label>
          <label><span>Notice days</span><input type="number" min="0" max="365" value={form.notice_period_days} onChange={(event) => updateField("notice_period_days", event.target.value)} /></label>
          <label><span>LinkedIn URL (optional)</span><input type="url" name="linkedin_url" autoComplete="off" value={form.linkedin_url} onChange={(event) => updateField("linkedin_url", event.target.value)} placeholder="https://www.linkedin.com/in/your-profile" maxLength={500} /></label>
          <label><span>Current company</span><input value={form.current_company} onChange={(event) => updateField("current_company", event.target.value)} /></label>
          <label><span>Current designation</span><input value={form.current_designation} onChange={(event) => updateField("current_designation", event.target.value)} /></label>
          <label><span>Experience years</span><input type="number" min="0" max="60" step="0.5" value={form.experience_years} onChange={(event) => updateField("experience_years", event.target.value)} /></label>
          <label><span>Expected CTC</span><input type="number" min="0" value={form.expected_ctc} onChange={(event) => updateField("expected_ctc", event.target.value)} /></label>
          <label><span>Currency</span><input value={form.currency} maxLength={3} onChange={(event) => updateField("currency", event.target.value.toUpperCase())} /></label>
          <label><span>Source</span><select value={form.source} onChange={(event) => updateField("source", event.target.value)}><option>Recruiter upload</option><option>Referral</option><option>Agency</option><option>Walk-in</option><option>LinkedIn</option><option>Direct sourcing</option></select></label>
          <label className="candidate-add-wide"><span>Skills</span><input value={form.skills} onChange={(event) => updateField("skills", event.target.value)} placeholder="Comma separated skills" /></label>
          <label className="candidate-add-wide"><span>Languages</span><input value={form.languages} onChange={(event) => updateField("languages", event.target.value)} placeholder="English, Arabic" /></label>
          <fieldset className="candidate-add-wide candidate-certifications">
            <legend>Certifications</legend>
            {form.certifications.map((certification, index) => (
              <div className="candidate-certification-row" key={index}>
                <input
                  aria-label={"Certification " + (index + 1)}
                  value={certification}
                  maxLength={120}
                  placeholder="Enter certification name"
                  onChange={(event) => updateField("certifications", form.certifications.map((item, position) => position === index ? event.target.value : item))}
                />
                <button className="secondary-button" type="button" aria-label={"Remove certification " + (index + 1)} onClick={() => updateField("certifications", form.certifications.filter((_, position) => position !== index))}>Remove</button>
              </div>
            ))}
            <button className="secondary-button" type="button" onClick={() => updateField("certifications", [...form.certifications, ""])}><Plus size={16} /> Add certification</button>
          </fieldset>
          <label className="candidate-add-wide"><span>Summary</span><textarea value={form.summary} onChange={(event) => updateField("summary", event.target.value)} rows={4} /></label>
        </div>
      </div>

      <div className="candidate-add-actions">
        <button className="secondary-button" type="button" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="primary-button" type="submit" disabled={busy || parsing}>
          {busy ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
          {profileMode ? "Store profile" : "Add candidate"}
        </button>
      </div>
    </form>
  );
}

function CandidateMoveMenu({ candidate, onApplicationTransition, onAiQueued, actionLocked = false, lockReason = "" }) {
  const liveApplications = liveCandidateApplications(candidate);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [details, setDetails] = useState([]);
  const [selectedTargets, setSelectedTargets] = useState({});

  useEffect(() => {
    setOpen(false);
    setBusy(false);
    setError("");
    setDetails([]);
    setSelectedTargets({});
  }, [candidate.id, (candidate.applications || []).map((app) => `${app.id}:${app.stage}:${app.status}`).join("|")]);

  async function toggleOpen() {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    setError("");
    if (details.length || !liveApplications.length) return;
    setBusy(true);
    try {
      const rows = await Promise.all(
        liveApplications.map((app) => api(`/api/applications/${app.id}`))
      );
      setDetails(rows);
      setSelectedTargets(Object.fromEntries(rows.map((row) => [row.id, ""])));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function requestMove(applicationId) {
    const detail = details.find((item) => Number(item.id) === Number(applicationId));
    const selectedTarget = selectedTargets[applicationId];
    if (!detail || !selectedTarget) return;
    setBusy(true);
    setError("");
    try {
      if (selectedTarget === "ai_screening") {
        await api("/api/ai-insights/screening-tests/assign", { method: "POST", body: JSON.stringify({ application_id: Number(detail.id), test_type: "technical", duration_minutes: 45 }) });
        onAiQueued?.({ type: "success", target: "/app/ai-screening-tests", destination: "AI Screening Tests", message: `${candidate.full_name} was sent to AI Screening Tests.` });
      } else if (selectedTarget === "needs_scheduling") {
        const transition = (detail.allowed_transitions || []).find((item) => item.target_stage === "Interview");
        onApplicationTransition?.(detail, "Interview", transition ? "workflow" : "manual");
        onAiQueued?.({ type: "success", destination: "Needs Scheduling", message: `${candidate.full_name} is being moved to the Needs Scheduling workflow. Confirm the pipeline movement to complete it.` });
      } else if (selectedTarget === "ai_interview") {
        await api("/api/ai-insights/agents/interview/start", { method: "POST", body: JSON.stringify({ application_id: Number(detail.id), delivery_mode: "web_link", duration_minutes: 30 }) });
        onAiQueued?.({ type: "success", target: "/app/interviews", destination: "AI Interview Queue", message: `${candidate.full_name} was sent directly to AI Interview Queue.` });
      } else if (selectedTarget.startsWith("stage:")) {
        const targetStage = selectedTarget.slice(6);
        onApplicationTransition?.(detail, targetStage, "workflow");
      }
      setOpen(false);
    } catch (moveError) {
      setError(moveError.message || "The candidate could not be moved to that destination.");
    } finally {
      setBusy(false);
    }
  }

  if (!liveApplications.length) {
    return null;
  }

  return (
    <div className="candidate-move-control">
      <button className="small-action candidate-stage-active" type="button" onClick={toggleOpen} disabled={actionLocked} title={actionLocked ? lockReason : "Candidate is attached to an active application"}>
        {busy ? <Loader2 className="spin" size={14} /> : <ArrowRightLeft size={14} />}
        Move stage
      </button>
      {open && (
        <div className="candidate-move-menu">
          <div className="candidate-move-menu-head">
            <strong>Push candidate into pipeline</strong>
            <small>Select the destination for each live application.</small>
          </div>
          {error && <div className="candidate-move-error">{error}</div>}
          {busy && !details.length ? (
            <div className="candidate-move-loading">
              <Loader2 className="spin" size={14} />
              <span>Loading available moves...</span>
            </div>
          ) : (
            <div className="candidate-move-list">
              {details.map((app) => (
                (() => {
                  const workflowTransitions = (app.allowed_transitions || []).filter((transition) => !(transition.target_stage === "Screening" && transition.status === "On Hold"));
                  return (
                    <div className="candidate-move-row" key={app.id}>
                      <div className="candidate-move-copy">
                        <strong>{app.requisition.req_code} - {app.requisition.title}</strong>
                        <small>Current stage: {app.stage}. Choose an operational module destination.</small>
                      </div>
                      <div className="candidate-move-actions">
                        <select
                          value={selectedTargets[app.id] || ""}
                          onChange={(event) => setSelectedTargets((current) => ({ ...current, [app.id]: event.target.value }))}
                        >
                          <option value="">Choose destination</option>
                          <optgroup label="Assessment destinations">
                            <option value="ai_screening">AI Screening Tests — assign structured test</option>
                          </optgroup>
                          <optgroup label="Interview destinations">
                            <option value="needs_scheduling">Needs Scheduling — arrange L1 interview</option>
                            <option value="ai_interview">AI Interview Queue — send AI interview directly</option>
                          </optgroup>
                          {workflowTransitions.some((transition) => transition.target_stage === "Offer") && <optgroup label="Decision destination"><option value="stage:Offer">Offers — prepare offer</option></optgroup>}
                          {workflowTransitions.some((transition) => transition.target_stage === "Pre-boarding") && <optgroup label="Joining destination"><option value="stage:Pre-boarding">Pre-boarding — start joining workflow</option></optgroup>}
                          {workflowTransitions.some((transition) => transition.target_stage === "Hired") && <optgroup label="Completion destination"><option value="stage:Hired">Hired — complete recruitment</option></optgroup>}
                        </select>
                        <button
                          className="small-action"
                          type="button"
                          disabled={!selectedTargets[app.id]}
                          onClick={() => requestMove(app.id)}
                        >
                          Move
                        </button>
                      </div>
                      <small className="candidate-move-empty">Choose AI Screening for a structured test, Needs Scheduling for a recruiter-led L1 interview, or AI Interview Queue for a direct AI interview.</small>
                    </div>
                  );
                })()
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CandidateRequisitionAttach({ candidate, requisitions, onAttach, actionLocked = false, lockReason = "" }) {
  const [open, setOpen] = useState(false);
  const [requisitionId, setRequisitionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const liveApplications = liveCandidateApplications(candidate);
  const attachedIds = new Set(liveApplications.map((application) => Number(application.requisition_id)));
  const available = (requisitions || []).filter((requisition) =>
    ["Open", "Approved", "Approved for Recruitment"].includes(requisition.status) && !attachedIds.has(Number(requisition.id))
  );

  async function attach() {
    if (!requisitionId) return;
    setBusy(true);
    setError("");
    try {
      await onAttach?.(candidate, Number(requisitionId));
      setOpen(false);
      setRequisitionId("");
    } catch (attachError) {
      setError(attachError.message || "Candidate could not be attached to this requisition.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="candidate-requisition-attach">
    <button className="small-action ghost-action" type="button" disabled={actionLocked || Boolean(liveApplications.length)} title={actionLocked || liveApplications.length ? lockReason || "Remove the current active requisition assignment before attaching another requisition." : "Attach candidate to a requisition"} onClick={() => setOpen((current) => !current)}>
      <BriefcaseBusiness size={14} /> {candidate.applications?.length ? "Attach requisition" : "Select requisition"}
    </button>
    {open && <div className="candidate-attach-menu">
      <strong>Attach candidate to requisition</strong>
      <small>Choose any approved requisition available in your workspace.</small>
      <select value={requisitionId} onChange={(event) => setRequisitionId(event.target.value)} disabled={busy || !available.length}>
        <option value="">{available.length ? "Search or select a requisition" : "No additional approved requisitions"}</option>
        {available.map((requisition) => <option key={requisition.id} value={requisition.id}>{requisition.req_code} — {requisition.title} — {requisition.department || requisition.country || "Open"}</option>)}
      </select>
      {error && <small className="candidate-move-error">{error}</small>}
      <div className="candidate-attach-actions"><button className="small-action" type="button" onClick={attach} disabled={!requisitionId || busy}>{busy ? <><Loader2 className="spin" size={14} /> Attaching…</> : "Attach candidate"}</button><button className="small-action ghost-action" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancel</button></div>
    </div>}
  </div>;
}

function CandidateAiQueueActions({ candidate, onQueued, actionLocked = false, lockReason = "" }) {
  const primaryApp = liveCandidateApplications(candidate)[0];
  const [busy, setBusy] = useState("");

  async function queueAi(kind) {
    if (!primaryApp?.id) {
      onQueued?.({
        type: "error",
        message: `${candidate.full_name} is not attached to a requisition yet. Add the candidate to a requisition first, then queue AI screening or calling.`
      });
      return;
    }
    setBusy(kind);
    try {
      const payload = kind === "screening"
        ? await api("/api/ai-insights/screening-tests/assign", {
          method: "POST",
          body: JSON.stringify({
            application_id: Number(primaryApp.id),
            test_type: "technical",
            duration_minutes: 45
          })
        })
        : await api("/api/ai-insights/interview-calls/queue", {
          method: "POST",
          body: JSON.stringify({
            application_id: Number(primaryApp.id),
            call_type: "phone_screen",
            minutes_from_now: 30
          })
        });
      const target = kind === "screening" ? "/app/ai-screening-tests" : "/app/ai-interview-calls";
      const destination = kind === "screening" ? "AI Screening Tests" : "AI Interview Calls";
      onQueued?.({
        type: "success",
        target,
        destination,
        message: kind === "screening"
          ? `${candidate.full_name} queued for AI screening. Opening ${destination}.`
          : `${candidate.full_name} queued for an AI interview call. Opening ${destination}.`,
        detail: kind === "screening"
          ? `Candidate link: ${payload.assessment?.candidate_link || "created"}`
          : `Candidate link: ${payload.call?.candidate_link || "created"}`
      });
    } catch (err) {
      onQueued?.({ type: "error", message: err.message || "Unable to queue AI action for this candidate." });
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      <button
        className="small-action inline-action"
        type="button"
        disabled={Boolean(busy) || actionLocked}
        onClick={() => queueAi("screening")}
        title={actionLocked ? lockReason : primaryApp?.id ? "Queue this candidate application for AI screening" : "Attach this candidate to a requisition first"}
      >
      {busy === "screening" ? <Loader2 className="spin" size={14} /> : <ClipboardList size={14} />}
        {busy === "screening" ? "Queuing..." : "Queue screening"}
      </button>
      <button
        className="small-action inline-action"
        type="button"
        disabled={Boolean(busy) || actionLocked}
        onClick={() => queueAi("call")}
        title={actionLocked ? lockReason : primaryApp?.id ? "Queue this candidate application for an AI voice call" : "Attach this candidate to a requisition first"}
      >
      {busy === "call" ? <Loader2 className="spin" size={14} /> : <PhoneCall size={14} />}
        {busy === "call" ? "Queuing..." : "Queue AI call"}
      </button>
    </>
  );
}

function CandidateDirectoryCard({ candidate, selected, onSelect, onNavigate, onApplicationTransition, onAiQueued, requisitions, onAttach, onEdit, onDetach, bulkSelected, onBulkSelect }) {
  const liveApplications = liveCandidateApplications(candidate);
  const primaryApp = liveApplications[0];
  const workflowControl = candidate.workflow_control || {};
  const actionLocked = workflowControl.can_act === false;
  const lockReason = workflowControl.reason || "Candidate workflow actions are unavailable.";
  return (
    <article className={`candidate-directory-card${selected ? " selected" : ""}`}>
      {onBulkSelect && <label className="candidate-bulk-check"><input type="checkbox" checked={bulkSelected} onChange={(event) => onBulkSelect(candidate.id, event.target.checked)} /> Select</label>}
      <button className="candidate-directory-main" type="button" onClick={() => onSelect(candidate.id)}>
        <div className="candidate-card-head">
          <div className="candidate-directory-identity">
            <div className="candidate-directory-avatar" aria-hidden="true"><UserRound size={20} /></div>
            <div>
              <strong>{candidate.full_name}</strong>
              <small>{[candidate.location, candidate.work_auth].filter(Boolean).join(" · ") || "Location and work authorization not set"}</small>
            </div>
          </div>
          <StatusPill value={workflowControl.status || candidate.screening_status || (candidate.consent_flag ? "Active" : "Pending")} />
        </div>
        <div className="candidate-card-meta">
          <div>
            <span>Source</span>
            <strong>{candidate.source || "Direct"}</strong>
            <small title={candidate.email || undefined}>{candidate.email || "No email on profile"}</small>
          </div>
          <div>
            <span>Applications</span>
            <strong>{liveApplications.length}</strong>
            <small>{primaryApp?.req_code || "No active application"}</small>
          </div>
          <div>
            <span>Last activity</span>
            <strong>{formatDate(candidate.last_activity_at)}</strong>
            <small>Open for context</small>
          </div>
        </div>
        <div className="tag-row candidate-card-tags">
          {(candidate.skills || []).map((skill) => <em key={skill}>{skill}</em>)}
        </div>
      </button>
      {actionLocked && <div className="candidate-workflow-lock" role="status"><strong>Actions locked</strong><span>{lockReason}</span></div>}
      <div className="candidate-card-actions">
        <CandidateAiQueueActions candidate={candidate} onQueued={onAiQueued} actionLocked={actionLocked} lockReason={lockReason} />
        <CandidateRequisitionAttach candidate={candidate} requisitions={requisitions} onAttach={onAttach} actionLocked={actionLocked} lockReason={lockReason} />
        <CandidateMoveMenu candidate={candidate} onApplicationTransition={onApplicationTransition} onAiQueued={onAiQueued} actionLocked={actionLocked} lockReason={lockReason} />
        {onEdit && <button className="small-action ghost-action" type="button" onClick={() => onEdit(candidate)}><Pencil size={14} /> Edit profile</button>}
        {removableCandidateApplications(candidate).length > 0 && (
          <button className="small-action ghost-action" type="button" onClick={() => onDetach(candidate)}><Unlink size={14} /> Remove from requisition</button>
        )}
        <button className="small-action ghost-action" type="button" onClick={() => onNavigate?.(`/app/candidates/${candidate.id}`)}>Details</button>
      </div>
    </article>
  );
}

const duplicateEmailSchema = z.string().email();
const duplicateFields = [
  { name: "full_name", label: "Full name", type: "text", autoComplete: "name" },
  { name: "email", label: "Email (optional)", type: "email", autoComplete: "email" },
  { name: "phone", label: "Phone (optional)", type: "tel", autoComplete: "tel" }
];

function duplicateRequestError(status) {
  if (status === 401) return "Your session has expired. Sign in again to check for duplicates.";
  if (status === 403) return "You don’t have permission to check for duplicates. Ask your administrator for access.";
  if (status === 400 || status === 422) return "The server rejected these details. Review the name, email, and phone, then try again.";
  if (status === 429) return "Too many checks were submitted. Wait a moment and try again.";
  return "The duplicate check couldn’t finish. Check your connection and try again.";
}

function DuplicateChecker({ selectedCandidate }) {
  const fieldId = useId();
  const blankForm = { candidate_id: "", full_name: "", email: "", phone: "" };
  const formFromCandidate = (candidate) => ({
    candidate_id: candidate?.id || "",
    full_name: candidate?.full_name || "",
    email: candidate?.email && !candidate.email.includes("***") ? candidate.email : "",
    phone: candidate?.phone && !candidate.phone.includes("***") ? candidate.phone : ""
  });
  const [form, setForm] = useState(() => formFromCandidate(selectedCandidate));
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [requestError, setRequestError] = useState("");

  useEffect(() => {
    setForm(formFromCandidate(selectedCandidate));
    setResult(null);
    setFieldErrors({});
    setRequestError("");
  }, [selectedCandidate?.id]);

  function changeField(event) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((current) => ({ ...current, [name]: undefined }));
    setRequestError("");
    setResult(null);
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const { full_name, email, phone } = form;
    const values = { full_name: full_name.trim(), email: email.trim(), phone: phone.trim() };
    const errors = {};
    if (values.full_name.length < 2) errors.full_name = "Enter a full name with at least 2 characters.";
    if (values.email && !duplicateEmailSchema.safeParse(values.email).success) {
      errors.email = "Enter a valid email address, such as name@example.com.";
    }
    if (values.phone && (!/^\+?[\d\s().-]+$/.test(values.phone) || !/^\d{7,15}$/.test(values.phone.replace(/\D/g, "")))) {
      errors.phone = "Enter 7 to 15 digits. You can include a country code and separators.";
    }
    setFieldErrors(errors);
    setRequestError("");
    setResult(null);
    const firstInvalid = Object.keys(errors)[0];
    if (firstInvalid) {
      event.currentTarget.elements.namedItem(firstInvalid)?.focus();
      return;
    }
    setBusy(true);
    try {
      setResult(await api("/api/candidates/detect-duplicates", {
        method: "POST",
        body: JSON.stringify({ ...values, candidate_id: form.candidate_id || undefined })
      }));
    } catch (error) {
      setRequestError(duplicateRequestError(error.status));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel duplicate-panel">
      <div className="panel-heading">
        <div>
          <span>Candidate intake</span>
          <h2>Duplicate detection</h2>
          <p className="panel-subcopy">Uses the selected profile by default. Edit values to check a new applicant before creation.</p>
        </div>
        {selectedCandidate && <StatusPill value="Selected profile" />}
      </div>
      <form onSubmit={submit} className="duplicate-form" noValidate>
        {duplicateFields.map(({ name, label, type, autoComplete }) => {
          const errorId = fieldId + "-" + name + "-error";
          return (
            <label className="duplicate-field" key={name}>
              <span>{label}</span>
              <input
                name={name}
                type={type}
                autoComplete={autoComplete}
                value={form[name]}
                onChange={changeField}
                required={name === "full_name"}
                minLength={name === "full_name" ? 2 : undefined}
                disabled={busy}
                aria-invalid={Boolean(fieldErrors[name])}
                aria-describedby={fieldErrors[name] ? errorId : undefined}
              />
              {fieldErrors[name] && <small className="field-error" id={errorId} role="alert">{fieldErrors[name]}</small>}
            </label>
          );
        })}
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? <Loader2 className="spin" size={16} /> : <ShieldCheck size={16} />}
          {busy ? "Checking…" : "Check"}
        </button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => {
          setForm(selectedCandidate ? formFromCandidate(selectedCandidate) : blankForm);
          setResult(null);
          setFieldErrors({});
          setRequestError("");
        }}>
          {selectedCandidate ? "Use selected" : "Clear"}
        </button>
      </form>
      {requestError && <p className="error-banner duplicate-request-error" role="alert">{requestError}</p>}
      {result && (
        <div className="duplicate-result">
          <StatusPill value={result.policy.includes("Block") ? "At Risk" : result.matches.length ? "Pending" : "Healthy"} />
          <strong>{result.policy}</strong>
          {!result.matches.length && <p className="muted-copy">No likely duplicate was found after excluding the selected record.</p>}
          {result.matches.map((match) => (
            <div key={match.candidate.id}>
              <span>{match.candidate.full_name}</span>
              <small>{match.reasons.join(", ")} - confidence {match.confidence}%</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function AiCvRanker({ candidates, onNavigate }) {
  const requisitions = useMemo(() => {
    const records = new Map();
    candidates.forEach((candidate) => {
      (candidate.applications || []).forEach((application) => {
        const requisitionId = Number(application.requisition_id);
        if (!requisitionId || records.has(requisitionId)) return;
        records.set(requisitionId, {
          id: requisitionId,
          code: application.req_code || `REQ-${requisitionId}`,
          title: application.requisition_title || "Active requisition"
        });
      });
    });
    return [...records.values()].sort((left, right) => left.code.localeCompare(right.code));
  }, [candidates]);
  const [requisitionId, setRequisitionId] = useState("");
  const [ranking, setRanking] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!requisitionId && requisitions.length) setRequisitionId(String(requisitions[0].id));
  }, [requisitionId, requisitions]);

  async function rank(event) {
    event.preventDefault();
    if (!requisitionId) return;
    setRanking(true);
    setError("");
    try {
      const response = await api(`/api/requisitions/${requisitionId}/recommendations/rank`, {
        method: "POST",
        headers: { "Idempotency-Key": `candidate-cv-rank-${requisitionId}-${Date.now()}` },
        body: JSON.stringify({})
      });
      setResult(response);
    } catch (rankError) {
      setError(rankError.message || "CV ranking could not be completed for this requisition.");
    } finally {
      setRanking(false);
    }
  }

  const ranked = (result?.results || []).slice(0, 3);
  return (
    <section className="panel policy-panel ai-cv-ranker-panel">
      <div className="panel-heading">
        <div>
          <span>Requisition matching</span>
          <h2>AI CV Ranker</h2>
        </div>
        <Sparkles size={20} />
      </div>
      <form className="ai-cv-ranker-form" onSubmit={rank}>
        <label>
          Rank CVs for requisition
          <select value={requisitionId} onChange={(event) => { setRequisitionId(event.target.value); setResult(null); }}>
            {!requisitions.length && <option value="">No active candidate applications</option>}
            {requisitions.map((requisition) => <option key={requisition.id} value={requisition.id}>{requisition.code} - {requisition.title}</option>)}
          </select>
        </label>
        <button className="primary-button" type="submit" disabled={!requisitionId || ranking}>
          {ranking ? <Loader2 className="spin" size={15} /> : <Sparkles size={15} />}
          {ranking ? "Ranking CVs" : "Run CV ranking"}
        </button>
      </form>
      {error && <div className="form-error-summary">{error}</div>}
      {!result && <p className="muted-copy">Ranks attached profiles using role evidence, skills, experience, profile quality, recency, and hard filters. Protected fields are excluded; recruiter review is required.</p>}
      {result && !ranked.length && <p className="muted-copy">No attached profiles are available for ranking in this requisition.</p>}
      {ranked.length > 0 && (
        <div className="ai-cv-ranker-results">
          {ranked.map((item, index) => {
            const candidate = item.candidate || item.application?.candidate || {};
            return (
              <button key={item.application_id || item.application?.id || index} type="button" onClick={() => candidate.id && onNavigate?.(`/app/candidates/${candidate.id}`)}>
                <span>#{index + 1}</span>
                <strong>{candidate.full_name || "Candidate profile"}</strong>
                <em>{Math.round(Number(item.score || 0))}% match</em>
                <small>{item.explanation?.top_factors?.[0]?.factor?.replaceAll("_", " ") || item.eligibility_status || "Recruiter review required"}</small>
              </button>
            );
          })}
          <button className="small-action" type="button" onClick={() => onNavigate?.(`/app/requisitions/${requisitionId}`)}>Open full requisition ranking</button>
        </div>
      )}
    </section>
  );
}


function CandidatesModule({ data, loading, role, search }) {
  const [filters, setFilters] = useState(defaultCandidateFilters);
  const allCandidates = data?.candidates || [];
  const filterOptions = useMemo(() => buildCandidateFilterOptions(allCandidates), [allCandidates]);
  const candidates = useMemo(
    () => allCandidates.filter((candidate) => matchesCandidateFilters(candidate, filters, search)),
    [allCandidates, filters, search]
  );
  return (
    <>
      <ModuleHeader
        eyebrow="Talent intake"
        title="Candidate Management"
        description="Review candidate profiles, protect PII by role, run duplicate checks, and track every application tied to a person."
      />
      <div className="module-grid">
        <DuplicateChecker />
        <AiCvRanker candidates={allCandidates} />
      </div>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>Talent pool</span>
            <h2>Candidate directory</h2>
          </div>
          <StatusPill value={loading ? "Pending" : `${candidates.length} profiles`} />
        </div>
        <CandidateSearchControls
          filters={filters}
          setFilters={setFilters}
          options={filterOptions}
          totalCount={allCandidates.length}
          resultCount={candidates.length}
        />
        {candidates.length === 0 ? (
          <EmptyModule
            icon={Users}
            title="No candidate records"
            copy="Candidates will appear here after your real career site, agency submissions, referrals, or import pipeline begins writing to the database."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Candidate</th><th>Source</th><th>Applications</th><th>Skills</th><th>Last activity</th></tr>
              </thead>
              <tbody>
                {candidates.map((candidate) => (
                  <tr key={candidate.id}>
                    <td><strong>{candidate.full_name}</strong><span>{candidate.location} - {candidate.work_auth}</span></td>
                    <td>{candidate.source || "Direct"}<span>{candidate.email}</span></td>
                    <td>{candidate.applications.length}<span>{candidate.applications[0]?.requisition_title || "No active application"}</span></td>
                    <td><div className="tag-row">{candidate.skills.slice(0, 4).map((skill) => <em key={skill}>{skill}</em>)}</div></td>
                    <td>{formatDate(candidate.last_activity_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export default function CandidatesModuleInteractive({ data, loading, role, search, onNavigate, onApplicationTransition, onCandidateCreated, requisitions = [], onAttachCandidate, intelligencePanel, addingCandidate, onCandidateChanged }) {
  const [filters, setFilters] = useState(defaultCandidateFilters);
  const [maintenance, setMaintenance] = useState(null);
  const [maintenanceNotice, setMaintenanceNotice] = useState("");
  const canEdit = ["Admin", "TA Lead", "Recruiter"].includes(role);
  const [aiQueueFeedback, setAiQueueFeedback] = useState(null);
  const [selectedCandidateIds, setSelectedCandidateIds] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const allCandidates = data?.candidates || [];
  const filterOptions = useMemo(() => buildCandidateFilterOptions(allCandidates), [allCandidates]);
  const candidates = useMemo(
    () => allCandidates.filter((candidate) => matchesCandidateFilters(candidate, filters, search)),
    [allCandidates, filters, search]
  );
  async function applyBulkAvailability(availability) {
    if (!selectedCandidateIds.size) return;
    setBulkBusy(true);
    try {
      await api("/api/candidates/bulk-availability", { method: "POST", body: JSON.stringify({ candidate_ids: [...selectedCandidateIds], availability }) });
      setSelectedCandidateIds(new Set());
      await onCandidateCreated?.();
    } finally {
      setBulkBusy(false);
    }
  }
  if (addingCandidate) {
    return (
      <CandidateIntakeForm
        onClose={() => onNavigate("/app/candidates")}
        onCreated={async (candidate) => {
          await onCandidateCreated?.(candidate);
          onNavigate(candidate?.id ? "/app/candidates/" + candidate.id : "/app/candidates");
        }}
      />
    );
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Talent intake"
        title="Candidate Management"
        description="Click any candidate to open a detailed recruitment profile with applications, skills, source, consent, and AI next-step guidance."
        action={
          <button className="primary-button" type="button" onClick={() => onNavigate("/app/candidates/new")}>
            <Plus size={16} />
            Add candidate
          </button>
        }
      />
      {maintenance && <CandidateMaintenanceDialog
        key={maintenance.candidate.id + "-" + maintenance.action}
        {...maintenance}
        applications={removableCandidateApplications(maintenance.candidate)}
        onClose={() => setMaintenance(null)}
        onSaved={async (message) => {
          setMaintenance(null);
          setMaintenanceNotice(message);
          try {
            await (onCandidateChanged || onCandidateCreated)?.();
          } catch {
            setMaintenanceNotice(message + " Refresh to see the updated list.");
          }
        }}
      />}
      {maintenanceNotice && <div className="success-banner" role="status">{maintenanceNotice}</div>}
      {aiQueueFeedback && (
        <div className={`candidate-handoff-toast ${aiQueueFeedback.type === "error" ? "error" : "success"}`} role="status" aria-live="polite">
          <strong>{aiQueueFeedback.type === "error" ? "Action blocked" : "Workflow updated"}</strong>
          <span>{aiQueueFeedback.message}</span>
          {aiQueueFeedback.detail ? <small>{aiQueueFeedback.detail}</small> : null}
        </div>
      )}
      <div className="candidate-workspace candidate-directory-workspace">
        <section className="panel candidate-directory-panel candidate-directory-lock" id="candidate-directory" data-action-target="candidate-directory" tabIndex={-1}>
          <div className="panel-heading">
            <div>
              <span>Talent pool</span>
              <h2>Candidate directory</h2>
            </div>
            <StatusPill value={loading ? "Pending" : `${candidates.length} profiles`} />
          </div>
          <CandidateSearchControls
            filters={filters}
            setFilters={setFilters}
            options={filterOptions}
            totalCount={allCandidates.length}
            resultCount={candidates.length}
          />
          <div className="candidate-bulk-toolbar">
            <label><input type="checkbox" checked={candidates.length > 0 && candidates.every((candidate) => selectedCandidateIds.has(candidate.id))} onChange={(event) => setSelectedCandidateIds(event.target.checked ? new Set(candidates.map((candidate) => candidate.id)) : new Set())} /> Select visible</label>
            <span>{selectedCandidateIds.size} selected</span>
            <button className="small-action" type="button" disabled={!selectedCandidateIds.size || bulkBusy} onClick={() => applyBulkAvailability("Available")}>Mark available</button>
            <button className="small-action" type="button" disabled={!selectedCandidateIds.size || bulkBusy} onClick={() => applyBulkAvailability("On Hold")}>Put on hold</button>
            <button className="small-action ghost-action" type="button" disabled={!selectedCandidateIds.size || bulkBusy} onClick={() => applyBulkAvailability("Do Not Contact")}>Do not contact</button>
          </div>
          {role === "Recruiter" && (
            <div className="recruiter-scope-filter">
              <span>Shared talent pool</span>
              <strong>Common CV directory visible across permitted roles</strong>
            </div>
          )}
          {candidates.length === 0 ? (
            <EmptyModule
              icon={Users}
              title={allCandidates.length ? "No matching candidates" : "No candidate records"}
              copy={allCandidates.length ? "Try a different search or reset the filters." : "Add a candidate or upload a CV to start building the directory."}
            />
          ) : (
            <div className="candidate-directory-list">
              {candidates.map((candidate) => (
                <CandidateDirectoryCard
                  key={candidate.id}
                  candidate={candidate}
                  selected={false}
                  onSelect={(candidateId) => onNavigate?.(`/app/candidates/${candidateId}`)}
                  onNavigate={onNavigate}
                  onApplicationTransition={onApplicationTransition}
                  requisitions={requisitions}
                  onAttach={onAttachCandidate}
                  onEdit={canEdit ? (candidate) => setMaintenance({ candidate, action: "edit" }) : undefined}
                  onDetach={(candidate) => setMaintenance({ candidate, action: "detach" })}
                  bulkSelected={selectedCandidateIds.has(candidate.id)}
                  onBulkSelect={(candidateId, checked) => setSelectedCandidateIds((current) => { const next = new Set(current); if (checked) next.add(candidateId); else next.delete(candidateId); return next; })}
                  onAiQueued={async (feedback) => {
                    setAiQueueFeedback(feedback);
                    if (feedback?.type === "success") {
                      window.setTimeout(() => {
                        if (feedback.target) onNavigate?.(feedback.target);
                      }, 700);
                      window.setTimeout(() => setAiQueueFeedback(null), 2600);
                      window.setTimeout(() => onCandidateCreated?.(), 1200);
                    } else {
                      window.setTimeout(() => setAiQueueFeedback(null), 4200);
                    }
                  }}
                />
              ))}
            </div>
          )}
        </section>
      </div>
      {intelligencePanel}
      <div className="module-grid">
        <DuplicateChecker />
        <AiCvRanker candidates={allCandidates} onNavigate={onNavigate} />
      </div>
    </>
  );
}

function CandidateProfilePanel({ candidate, role }) {
  if (!candidate) {
    return (
      <aside className="candidate-profile-panel panel">
        <EmptyModule icon={Users} title="Select a candidate" copy="Click a candidate row to open the detailed candidate workspace." />
      </aside>
    );
  }
  const primaryApp = candidate.applications?.[0];
  const profile = candidate.profile || {};
  const aiRecommendation = primaryApp
    ? primaryApp.score >= 75
      ? "Strong match. Prioritize recruiter review and shortlist if role requirements are confirmed."
      : primaryApp.score >= 55
        ? "Moderate match. Review missing skills, notice period, and compensation before progressing."
        : "Needs review. Check missing skills and role fit before action."
    : "No active application found for this candidate.";
  return (
    <aside className="candidate-profile-panel candidate-detail-panel panel">
      <div className="detail-title">
        <div>
          <span>Candidate profile</span>
          <h2>{candidate.full_name}</h2>
          <p>{candidate.location} - {candidate.work_auth} - {candidate.source || "Direct"}</p>
        </div>
        <StatusPill value={candidate.screening_status || (candidate.consent_flag ? "Active" : "Pending")} />
      </div>
      <div className="detail-grid candidate-detail-grid">
        <div><span>Email</span><strong>{candidate.email || "Not available"}</strong></div>
        <div><span>Phone</span><strong>{candidate.phone || "Not available"}</strong></div>
        <div><span>Notice</span><strong>{candidate.notice_period_days ?? 0} days</strong></div>
        <div><span>Expected CTC</span><strong>{candidate.expected_ctc ? formatMoney(candidate.expected_ctc, candidate.currency) : role === "Recruiter" ? "Role protected" : "Not set"}</strong></div>
      </div>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>AI candidate readout</h3>
          <StatusPill value={primaryApp ? `${primaryApp.score} score` : "No app"} />
        </div>
        <p className="muted-copy">{aiRecommendation}</p>
      </section>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>Applications</h3>
          <span>{candidate.applications?.length || 0}</span>
        </div>
        <div className="candidate-application-list">
          {(candidate.applications || []).map((app) => (
            <div className="compact-row candidate-application-row workflow-item" key={app.id}>
              <span className="workflow-item-icon"><BriefcaseBusiness size={15} /></span>
              <div>
                <strong>{app.req_code} - {app.requisition_title}</strong>
                <span>{app.screening_status || app.stage} - {app.status} - submitted {formatDate(app.submitted_at)}</span>
                {app.disposition_code && <small>Disposition: {app.disposition_code.replaceAll("_", " ")}{app.disposition_reason ? ` - ${app.disposition_reason}` : ""}{app.reusable ? " - reusable" : ""}</small>}
              </div>
              <StatusPill value={`${app.score} score`} />
            </div>
          ))}
        </div>
      </section>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>Skills and languages</h3>
          <span>{candidate.skills?.length || 0} skills</span>
        </div>
        <div className="tag-row">{(candidate.skills || []).map((skill) => <em key={skill}>{skill}</em>)}</div>
        <div className="tag-row language-row">{(candidate.languages || []).map((language) => <em key={language}>{language}</em>)}</div>
      </section>
      <section className="mini-section">
        <div className="mini-heading">
          <h3>Profile data</h3>
          <span>Source and consent</span>
        </div>
        <div className="health-list candidate-profile-facts">
          <div><ShieldCheck size={15} /><span>Consent</span><strong>{candidate.consent_flag ? "Granted" : "Missing"}</strong></div>
          <div><Database size={15} /><span>Experience</span><strong>{profile.experience_years ?? "Not set"}</strong></div>
          <div><Database size={15} /><span>Source ref</span><strong>{candidate.source_ref || "No source ref"}</strong></div>
          <div><Link2 size={15} /><span>LinkedIn</span><strong>{profile.linkedin_url || "Not provided"}</strong></div>
        </div>
      </section>
    </aside>
  );
}

